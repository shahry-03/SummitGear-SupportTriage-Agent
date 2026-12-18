const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const KNOWLEDGE_DIR = process.env.KNOWLEDGE_DIR || path.resolve(__dirname, '..', 'knowledge');
const N8N_URL = (process.env.N8N_URL || 'http://localhost:5678').replace(/\/+$/, '');
const N8N_CHAT_WEBHOOK_URL = process.env.N8N_CHAT_WEBHOOK_URL || `${N8N_URL}/webhook/chat`;
const N8N_INGEST_WEBHOOK_URL = process.env.N8N_INGEST_WEBHOOK_URL || `${N8N_URL}/webhook/ingest`;
const QDRANT_URL = (process.env.QDRANT_URL || 'http://localhost:6333').replace(/\/+$/, '');
const SQLITE_PATH = process.env.SQLITE_PATH || path.join(__dirname, 'data', 'audit.sqlite');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png'
};

function parseSources(value) {
  if (Array.isArray(value)) return value.map((s) => String(s));
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.map((s) => String(s)) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function normalizeRow(row) {
  return {
    id: Number(row.id),
    ticket_id: row.ticket_id || null,
    session_id: String(row.session_id || ''),
    customer_email: String(row.customer_email || 'guest@summitgear.example'),
    question: String(row.question || ''),
    answer: String(row.answer || ''),
    status: row.status === 'escalated' ? 'escalated' : 'answered',
    sources: parseSources(row.sources),
    confidence: Number(Number(row.confidence || 0).toFixed(2)),
    top_retrieval_score: Number(Number(row.top_retrieval_score || 0).toFixed(4)),
    handoff_reason: String(row.handoff_reason || ''),
    discord_notified: Boolean(row.discord_notified),
    latency_ms: Number(row.latency_ms || 0),
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at || new Date().toISOString())
  };
}

function computeStats(rows) {
  const total = rows.length;
  let answered = 0;
  let escalated = 0;
  let confidenceSum = 0;
  let latencySum = 0;
  let discordAlertsSent = 0;

  for (const r of rows) {
    if (r.status === 'escalated') {
      escalated += 1;
    } else {
      answered += 1;
    }
    confidenceSum += Number(r.confidence || 0);
    latencySum += Number(r.latency_ms || 0);
    if (r.discord_notified) discordAlertsSent += 1;
  }

  return {
    total,
    answered,
    escalated,
    deflection_rate: total > 0 ? Number(((answered / total) * 100).toFixed(1)) : 0,
    avg_confidence: total > 0 ? Number((confidenceSum / total).toFixed(2)) : 0,
    avg_latency_ms: total > 0 ? Math.round(latencySum / total) : 0,
    discord_alerts_sent: discordAlertsSent
  };
}

async function createStorageAdapter() {
  const databaseUrl = (process.env.DATABASE_URL || '').trim();
  if (databaseUrl) {
    let pool = null;
    try {
      const { Pool } = require('pg');
      pool = new Pool({ connectionString: databaseUrl });
      const initSql = `
        CREATE TABLE IF NOT EXISTS audit_logs (
          id SERIAL PRIMARY KEY,
          ticket_id VARCHAR(32),
          session_id VARCHAR(128) NOT NULL,
          customer_email VARCHAR(255) DEFAULT 'guest@summitgear.example',
          question TEXT NOT NULL,
          answer TEXT NOT NULL,
          status VARCHAR(20) NOT NULL CHECK (status IN ('answered', 'escalated')),
          sources JSONB NOT NULL DEFAULT '[]'::jsonb,
          confidence REAL NOT NULL DEFAULT 0.0,
          top_retrieval_score REAL NOT NULL DEFAULT 0.0,
          handoff_reason TEXT DEFAULT '',
          discord_notified BOOLEAN NOT NULL DEFAULT FALSE,
          latency_ms INTEGER NOT NULL DEFAULT 0,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs (created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_audit_logs_status ON audit_logs (status);
      `;
      let connected = false;
      let lastErr = null;
      for (let attempt = 1; attempt <= 10; attempt += 1) {
        try {
          await pool.query(initSql);
          connected = true;
          break;
        } catch (err) {
          lastErr = err;
          console.warn(`[db] PostgreSQL connection attempt ${attempt}/10 failed (${err.message}); retrying in 1500ms...`);
          if (attempt < 10) {
            await new Promise((resolve) => setTimeout(resolve, 1500));
          }
        }
      }
      if (!connected) {
        throw lastErr || new Error('Failed to connect to PostgreSQL');
      }
      return {
        kind: 'postgres',
        async ping() {
          await pool.query('SELECT 1');
          return true;
        },
        async insertLog(entry) {
          const result = await pool.query(
            `INSERT INTO audit_logs (
              ticket_id, session_id, customer_email, question, answer, status,
              sources, confidence, top_retrieval_score, handoff_reason, discord_notified, latency_ms
            ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11,$12)
            RETURNING *`,
            [
              entry.ticket_id,
              entry.session_id,
              entry.customer_email,
              entry.question,
              entry.answer,
              entry.status,
              JSON.stringify(entry.sources),
              entry.confidence,
              entry.top_retrieval_score,
              entry.handoff_reason,
              entry.discord_notified,
              entry.latency_ms
            ]
          );
          return normalizeRow(result.rows[0]);
        },
        async listLogs({ status = 'all', limit = 50 } = {}) {
          const allRes = await pool.query(
            `SELECT status, confidence, latency_ms, discord_notified FROM audit_logs`
          );
          const stats = computeStats(allRes.rows);

          const hasFilter = status === 'answered' || status === 'escalated';
          const logsRes = hasFilter
            ? await pool.query(
                `SELECT * FROM audit_logs WHERE status = $1 ORDER BY created_at DESC, id DESC LIMIT $2`,
                [status, limit]
              )
            : await pool.query(
                `SELECT * FROM audit_logs ORDER BY created_at DESC, id DESC LIMIT $1`,
                [limit]
              );
          return { stats, logs: logsRes.rows.map(normalizeRow) };
        },
        async exportAll() {
          const res = await pool.query(`SELECT * FROM audit_logs ORDER BY created_at DESC, id DESC`);
          return res.rows.map(normalizeRow);
        },
        async clearLogs() {
          const res = await pool.query(`DELETE FROM audit_logs`);
          return res.rowCount || 0;
        },
        async close() {
          await pool.end();
        }
      };
    } catch (err) {
      if (pool) {
        await pool.end().catch(() => {});
      }
      console.warn(`[db] PostgreSQL unavailable (${err.message}), falling back to node:sqlite.`);
    }
  }

  const { DatabaseSync } = require('node:sqlite');
  fs.mkdirSync(path.dirname(SQLITE_PATH), { recursive: true });
  const db = new DatabaseSync(SQLITE_PATH);
  db.exec(`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id TEXT,
      session_id TEXT NOT NULL,
      customer_email TEXT DEFAULT 'guest@summitgear.example',
      question TEXT NOT NULL,
      answer TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('answered', 'escalated')),
      sources TEXT NOT NULL DEFAULT '[]',
      confidence REAL NOT NULL DEFAULT 0.0,
      top_retrieval_score REAL NOT NULL DEFAULT 0.0,
      handoff_reason TEXT DEFAULT '',
      discord_notified INTEGER NOT NULL DEFAULT 0,
      latency_ms INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs (created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_status ON audit_logs (status);
  `);

  const insertStmt = db.prepare(`
    INSERT INTO audit_logs (
      ticket_id, session_id, customer_email, question, answer, status,
      sources, confidence, top_retrieval_score, handoff_reason, discord_notified, latency_ms
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const getByIdStmt = db.prepare(`SELECT * FROM audit_logs WHERE id = ?`);

  return {
    kind: 'sqlite',
    async ping() {
      db.prepare('SELECT 1').get();
      return true;
    },
    async insertLog(entry) {
      const info = insertStmt.run(
        entry.ticket_id,
        entry.session_id,
        entry.customer_email,
        entry.question,
        entry.answer,
        entry.status,
        JSON.stringify(entry.sources),
        entry.confidence,
        entry.top_retrieval_score,
        entry.handoff_reason,
        entry.discord_notified ? 1 : 0,
        entry.latency_ms
      );
      const row = getByIdStmt.get(info.lastInsertRowid);
      return normalizeRow(row);
    },
    async listLogs({ status = 'all', limit = 50 } = {}) {
      const allRows = db.prepare(`SELECT status, confidence, latency_ms, discord_notified FROM audit_logs`).all();
      const stats = computeStats(allRows);
      const hasFilter = status === 'answered' || status === 'escalated';
      const rows = hasFilter
        ? db.prepare(`SELECT * FROM audit_logs WHERE status = ? ORDER BY created_at DESC, id DESC LIMIT ?`).all(status, limit)
        : db.prepare(`SELECT * FROM audit_logs ORDER BY created_at DESC, id DESC LIMIT ?`).all(limit);
      return { stats, logs: rows.map(normalizeRow) };
    },
    async exportAll() {
      const rows = db.prepare(`SELECT * FROM audit_logs ORDER BY created_at DESC, id DESC`).all();
      return rows.map(normalizeRow);
    },
    async clearLogs() {
      const info = db.prepare(`DELETE FROM audit_logs`).run();
      return Number(info.changes || 0);
    },
    async close() {
      db.close();
    }
  };
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Request payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON request body'));
      }
    });
    req.on('error', reject);
  });
}

function csvEscape(val) {
  const str = String(val ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

async function fetchWithTimeout(targetUrl, options = {}, timeoutMs = 4000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(targetUrl, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function checkHealth(storage) {
  let dbHealthy = false;
  try {
    dbHealthy = await storage.ping();
  } catch {
    dbHealthy = false;
  }

  let qdrantStatus = { online: false, collection_exists: false, points_count: 0 };
  try {
    const qRes = await fetchWithTimeout(`${QDRANT_URL}/collections/summitgear_kb`, {}, 3000);
    if (qRes.ok) {
      const qData = await qRes.json();
      qdrantStatus = {
        online: true,
        collection_exists: true,
        points_count: Number(qData?.result?.points_count ?? 0)
      };
    } else if (qRes.status === 404) {
      qdrantStatus = { online: true, collection_exists: false, points_count: 0 };
    }
  } catch {
    qdrantStatus = { online: false, collection_exists: false, points_count: 0 };
  }

  let n8nStatus = { online: false };
  try {
    const nRes = await fetchWithTimeout(`${N8N_URL}/healthz`, {}, 3000);
    n8nStatus = { online: nRes.ok };
  } catch {
    n8nStatus = { online: false };
  }

  return {
    ok: dbHealthy,
    services: {
      db: { online: dbHealthy, engine: storage.kind },
      qdrant: qdrantStatus,
      n8n: n8nStatus
    }
  };
}

function loadKnowledgeDocs() {
  if (!fs.existsSync(KNOWLEDGE_DIR)) {
    return [];
  }
  const files = fs
    .readdirSync(KNOWLEDGE_DIR)
    .filter((f) => f.endsWith('.md'))
    .sort();

  return files.map((filename) => {
    const fullPath = path.join(KNOWLEDGE_DIR, filename);
    const content = fs.readFileSync(fullPath, 'utf8');
    const firstHeading = content.split(/\r?\n/).find((l) => l.trim().startsWith('#'));
    const title = firstHeading ? firstHeading.replace(/^#+\s*/, '').trim() : filename;
    return {
      filename,
      title,
      content,
      bytes: Buffer.byteLength(content, 'utf8')
    };
  });
}

function serveStatic(res, filePath) {
  if (!fs.existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
}

async function proxyWebhook(targetUrl, bodyObj, timeoutMs, actionLabel) {
  let upstream;
  try {
    upstream = await fetchWithTimeout(
      targetUrl,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyObj)
      },
      timeoutMs
    );
  } catch (err) {
    return {
      statusCode: 502,
      payload: {
        ok: false,
        error: `Could not reach n8n ${actionLabel} webhook (${err.message}).`,
        hint: 'Ensure Docker services are running and n8n has started.'
      }
    };
  }

  const rawText = await upstream.text();
  let parsed = null;
  try {
    parsed = rawText ? JSON.parse(rawText) : {};
  } catch {
    parsed = { raw: rawText };
  }

  if (!upstream.ok) {
    const isNotRegistered = upstream.status === 404;
    return {
      statusCode: 502,
      payload: {
        ok: false,
        upstream_status: upstream.status,
        error: parsed?.message || parsed?.error || `n8n ${actionLabel} webhook returned HTTP ${upstream.status}`,
        hint: isNotRegistered
          ? 'n8n returned 404: import & activate both workflows using ./scripts/import-workflows.sh (or toggle Active ON in http://localhost:5678).'
          : 'Check n8n workflow execution logs at http://localhost:5678 and verify GEMINI_API_KEY in .env.'
      }
    };
  }

  return { statusCode: 200, payload: parsed };
}

async function main() {
  const storage = await createStorageAdapter();

  const server = http.createServer(async (req, res) => {
    try {
      const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const pathname = parsedUrl.pathname;

      if (req.method === 'GET' && (pathname === '/' || pathname === '/chat.html')) {
        return serveStatic(res, path.join(PUBLIC_DIR, 'index.html'));
      }
      if (req.method === 'GET' && pathname === '/styles.css') {
        return serveStatic(res, path.join(PUBLIC_DIR, 'styles.css'));
      }
      if (req.method === 'GET' && pathname === '/app.js') {
        return serveStatic(res, path.join(PUBLIC_DIR, 'app.js'));
      }

      if (req.method === 'GET' && pathname === '/api/health') {
        const health = await checkHealth(storage);
        return sendJson(res, health.ok ? 200 : 503, health);
      }

      if (req.method === 'GET' && pathname === '/api/knowledge') {
        const docs = loadKnowledgeDocs();
        return sendJson(res, 200, docs);
      }

      if (req.method === 'POST' && pathname === '/api/chat') {
        const body = await readJsonBody(req);
        const message = String(body.message || '').trim();
        if (!message) {
          return sendJson(res, 400, { ok: false, error: 'Field "message" is required.' });
        }
        const sessionId = String(body.sessionId || `sess-${Date.now()}`).trim();
        const customerEmail = String(body.customerEmail || 'guest@summitgear.example').trim();
        const proxied = await proxyWebhook(
          N8N_CHAT_WEBHOOK_URL,
          { message, sessionId, customerEmail },
          45000,
          'chat'
        );
        return sendJson(res, proxied.statusCode, proxied.payload);
      }

      if (req.method === 'POST' && pathname === '/api/ingest') {
        const proxied = await proxyWebhook(
          N8N_INGEST_WEBHOOK_URL,
          { trigger: 'web-ui', requestedAt: new Date().toISOString() },
          60000,
          'ingest'
        );
        return sendJson(res, proxied.statusCode, proxied.payload);
      }

      if (req.method === 'POST' && pathname === '/api/logs') {
        const body = await readJsonBody(req);
        const question = String(body.question || '').trim();
        const answer = String(body.answer || '').trim();
        if (!question || !answer) {
          return sendJson(res, 400, { ok: false, error: 'Fields "question" and "answer" are required.' });
        }
        const status = body.status === 'escalated' ? 'escalated' : 'answered';
        const confidenceNum = Number(body.confidence);
        const topScoreNum = Number(body.top_retrieval_score);
        const latencyNum = Number(body.latency_ms);

        const inserted = await storage.insertLog({
          ticket_id: body.ticket_id ? String(body.ticket_id).slice(0, 32) : null,
          session_id: String(body.session_id || `sess-${Date.now()}`).slice(0, 128),
          customer_email: String(body.customer_email || 'guest@summitgear.example').slice(0, 255),
          question,
          answer,
          status,
          sources: parseSources(body.sources),
          confidence: Number.isFinite(confidenceNum) ? Math.max(0, Math.min(1, confidenceNum)) : 0,
          top_retrieval_score: Number.isFinite(topScoreNum) ? Math.max(0, Math.min(1, topScoreNum)) : 0,
          handoff_reason: String(body.handoff_reason || ''),
          discord_notified: Boolean(body.discord_notified),
          latency_ms: Number.isFinite(latencyNum) ? Math.max(0, Math.round(latencyNum)) : 0
        });
        return sendJson(res, 201, { ok: true, ...inserted });
      }

      if (req.method === 'GET' && pathname === '/api/logs') {
        const rawStatus = parsedUrl.searchParams.get('status') || 'all';
        const status = ['all', 'answered', 'escalated'].includes(rawStatus) ? rawStatus : 'all';
        const rawLimit = Number(parsedUrl.searchParams.get('limit') || 50);
        const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(500, Math.round(rawLimit))) : 50;
        const result = await storage.listLogs({ status, limit });
        return sendJson(res, 200, {
          ok: true,
          storage: storage.kind,
          stats: result.stats,
          logs: result.logs
        });
      }

      if (req.method === 'GET' && pathname === '/api/logs.csv') {
        const rows = await storage.exportAll();
        const header = [
          'id',
          'created_at',
          'ticket_id',
          'session_id',
          'customer_email',
          'status',
          'confidence',
          'top_retrieval_score',
          'sources',
          'handoff_reason',
          'discord_notified',
          'latency_ms',
          'question',
          'answer'
        ];
        const lines = [header.join(',')];
        for (const r of rows) {
          lines.push(
            [
              r.id,
              r.created_at,
              r.ticket_id || '',
              r.session_id,
              r.customer_email,
              r.status,
              r.confidence,
              r.top_retrieval_score,
              r.sources.join('; '),
              r.handoff_reason,
              r.discord_notified ? 'true' : 'false',
              r.latency_ms,
              r.question,
              r.answer
            ]
              .map(csvEscape)
              .join(',')
          );
        }
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="summitgear-reliability-log.csv"',
          'Cache-Control': 'no-store'
        });
        res.end(lines.join('\r\n') + '\r\n');
        return;
      }

      if (req.method === 'DELETE' && pathname === '/api/logs') {
        const deleted = await storage.clearLogs();
        return sendJson(res, 200, { ok: true, deleted });
      }

      return sendJson(res, 404, { ok: false, error: 'Route not found' });
    } catch (err) {
      console.error('[server error]', err);
      return sendJson(res, 500, { ok: false, error: err.message || 'Internal server error' });
    }
  });

  server.listen(PORT, HOST, () => {
    console.log(`SummitGear SupportTriage web console listening on http://${HOST}:${PORT} (storage=${storage.kind})`);
  });

  const shutdown = async () => {
    server.close(async () => {
      try {
        await storage.close();
      } catch {
        // ignore close error on shutdown
      }
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
