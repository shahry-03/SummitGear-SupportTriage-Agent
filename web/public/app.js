const state = {
  sessionId: generateSessionId(),
  filterStatus: 'all',
  logs: [],
  busy: false
};

const els = {
  pillN8n: document.getElementById('pillN8n'),
  pillQdrant: document.getElementById('pillQdrant'),
  pillDb: document.getElementById('pillDb'),
  sessionLabel: document.getElementById('sessionLabel'),
  btnNewSession: document.getElementById('btnNewSession'),
  btnDocs: document.getElementById('btnDocs'),
  btnSyncKb: document.getElementById('btnSyncKb'),
  btnRefreshLogs: document.getElementById('btnRefreshLogs'),
  btnClearLogs: document.getElementById('btnClearLogs'),
  chatThread: document.getElementById('chatThread'),
  chatForm: document.getElementById('chatForm'),
  chatInput: document.getElementById('chatInput'),
  customerEmail: document.getElementById('customerEmail'),
  btnSend: document.getElementById('btnSend'),
  kpiTotal: document.getElementById('kpiTotal'),
  kpiStorage: document.getElementById('kpiStorage'),
  kpiAnswered: document.getElementById('kpiAnswered'),
  kpiDeflection: document.getElementById('kpiDeflection'),
  kpiEscalated: document.getElementById('kpiEscalated'),
  kpiDiscord: document.getElementById('kpiDiscord'),
  kpiConfidence: document.getElementById('kpiConfidence'),
  kpiLatency: document.getElementById('kpiLatency'),
  logsTbody: document.getElementById('logsTbody'),
  detailDrawer: document.getElementById('detailDrawer'),
  detailTitle: document.getElementById('detailTitle'),
  detailContent: document.getElementById('detailContent'),
  btnCloseDetail: document.getElementById('btnCloseDetail'),
  docsModal: document.getElementById('docsModal'),
  docsBody: document.getElementById('docsBody'),
  btnCloseDocs: document.getElementById('btnCloseDocs'),
  toastRegion: document.getElementById('toastRegion')
};

function generateSessionId() {
  return `sg-${Math.random().toString(36).slice(2, 8)}`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(message, isError = false) {
  const div = document.createElement('div');
  div.className = `toast ${isError ? 'toast-err' : ''}`;
  div.textContent = message;
  els.toastRegion.appendChild(div);
  setTimeout(() => div.remove(), 4500);
}

function updateSessionUI() {
  els.sessionLabel.textContent = `Session: ${state.sessionId}`;
}

function setPill(el, statusClass, text) {
  el.className = `pill ${statusClass}`;
  el.innerHTML = `<span class="dot"></span>${escapeHtml(text)}`;
}

async function refreshHealth() {
  try {
    const res = await fetch('/api/health');
    const data = await res.json();
    const s = data.services || {};

    if (s.n8n?.online) {
      setPill(els.pillN8n, 'pill-ok', 'n8n: online');
    } else {
      setPill(els.pillN8n, 'pill-err', 'n8n: offline');
    }

    if (s.qdrant?.online) {
      const count = Number(s.qdrant.points_count || 0);
      if (s.qdrant.collection_exists && count > 0) {
        setPill(els.pillQdrant, 'pill-ok', `Qdrant KB: ${count} vectors`);
      } else {
        setPill(els.pillQdrant, 'pill-warn', 'Qdrant KB: empty (click Sync KB)');
      }
    } else {
      setPill(els.pillQdrant, 'pill-err', 'Qdrant: offline');
    }

    if (s.db?.online) {
      setPill(els.pillDb, 'pill-ok', `DB: ${s.db.engine}`);
    } else {
      setPill(els.pillDb, 'pill-err', 'DB: offline');
    }
  } catch {
    setPill(els.pillN8n, 'pill-err', 'n8n: error');
    setPill(els.pillQdrant, 'pill-err', 'Qdrant: error');
    setPill(els.pillDb, 'pill-err', 'DB: error');
  }
}

function scrollChatToBottom() {
  els.chatThread.scrollTop = els.chatThread.scrollHeight;
}

function appendUserMessage(text) {
  const div = document.createElement('div');
  div.className = 'msg msg-user';
  div.innerHTML = `
    <div class="msg-meta">
      <span>Customer</span>
      <span class="mono">${escapeHtml(state.sessionId)}</span>
    </div>
    <div class="msg-body">${escapeHtml(text)}</div>
  `;
  els.chatThread.appendChild(div);
  scrollChatToBottom();
}

function appendTypingIndicator() {
  const div = document.createElement('div');
  div.className = 'msg msg-agent';
  div.id = 'typingIndicator';
  div.innerHTML = `
    <div class="msg-meta">
      <span class="badge badge-info">Searching Qdrant &amp; evaluating guardrails...</span>
    </div>
    <div class="msg-body">Thinking...</div>
  `;
  els.chatThread.appendChild(div);
  scrollChatToBottom();
  return div;
}

function appendAgentMessage(res) {
  const isEscalated = res.status === 'escalated' || Boolean(res.needs_human);
  const confPct = Math.round(Number(res.confidence || 0) * 100);
  const latency = Number(res.latency_ms || 0);
  const sources = Array.isArray(res.sources) ? res.sources : [];
  const chunks = Array.isArray(res.retrieved_chunks) ? res.retrieved_chunks : [];

  const statusBadge = isEscalated
    ? `<span class="badge badge-amber">⚠ Escalated to Human${res.ticket_id ? ' • #' + escapeHtml(res.ticket_id) : ''}</span>`
    : `<span class="badge badge-emerald">✓ Grounded Answer</span>`;

  const discordBadge = isEscalated
    ? res.discord_notified
      ? `<span class="badge badge-info">Discord Alert Sent</span>`
      : `<span class="badge badge-muted">Discord Webhook Not Set</span>`
    : '';

  const sourcesHtml = sources.length
    ? `<div class="source-row"><span class="quick-label">Sources:</span>${sources
        .map((s) => `<span class="source-tag">${escapeHtml(s)}</span>`)
        .join('')}</div>`
    : `<div class="source-row"><span class="quick-label">Sources:</span><span class="badge badge-muted">No matching policy doc</span></div>`;

  const handoffHtml = isEscalated && res.handoff_reason
    ? `<div class="handoff-box"><strong>Handoff Reason:</strong> ${escapeHtml(res.handoff_reason)}</div>`
    : '';

  const evidenceHtml = chunks.length
    ? `<details class="evidence-drawer">
         <summary>RAG Evidence (${chunks.length} retrieved chunks)</summary>
         ${chunks
           .map(
             (c) => `
             <div class="evidence-chunk">
               <div class="evidence-chunk-head">
                 <span>${escapeHtml(c.source)}</span>
                 <span>score: ${escapeHtml(c.score)}</span>
               </div>
               <pre>${escapeHtml(c.excerpt)}</pre>
             </div>`
           )
           .join('')}
       </details>`
    : '';

  const div = document.createElement('div');
  div.className = `msg msg-agent ${isEscalated ? 'msg-escalated' : 'msg-answered'}`;
  div.innerHTML = `
    <div class="msg-meta">
      <div class="msg-meta-left">${statusBadge}${discordBadge}</div>
      <div class="msg-meta-right">
        <span class="badge badge-muted">Conf: ${confPct}%</span>
        <span class="badge badge-muted">${latency} ms</span>
      </div>
    </div>
    <div class="msg-body">${escapeHtml(res.answer || 'No response body')}</div>
    ${sourcesHtml}
    ${handoffHtml}
    ${evidenceHtml}
  `;
  els.chatThread.appendChild(div);
  scrollChatToBottom();
}

function appendErrorMessage(errObj) {
  const div = document.createElement('div');
  div.className = 'msg msg-agent';
  div.innerHTML = `
    <div class="msg-meta">
      <span class="badge badge-red">Request Failed</span>
    </div>
    <div class="msg-body">${escapeHtml(errObj.error || 'Unknown error')}${
      errObj.hint ? '\n\nHint: ' + escapeHtml(errObj.hint) : ''
    }</div>
  `;
  els.chatThread.appendChild(div);
  scrollChatToBottom();
}

async function sendMessage(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed || state.busy) return;

  state.busy = true;
  els.btnSend.disabled = true;
  els.chatInput.value = '';
  appendUserMessage(trimmed);
  const typingEl = appendTypingIndicator();

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: trimmed,
        sessionId: state.sessionId,
        customerEmail: els.customerEmail.value.trim() || 'guest@summitgear.example'
      })
    });
    const data = await res.json();
    typingEl.remove();

    if (!res.ok || data.ok === false) {
      appendErrorMessage(data);
      showToast(data.error || 'Chat request failed', true);
    } else {
      appendAgentMessage(data);
      await refreshLogs();
    }
  } catch (err) {
    typingEl.remove();
    appendErrorMessage({ error: err.message });
    showToast(err.message, true);
  } finally {
    state.busy = false;
    els.btnSend.disabled = false;
    els.chatInput.focus();
  }
}

function formatTime(iso) {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return iso;
  }
}

function renderLogs(data) {
  const stats = data.stats || {};
  state.logs = Array.isArray(data.logs) ? data.logs : [];

  els.kpiTotal.textContent = String(stats.total ?? 0);
  els.kpiStorage.textContent = `Storage: ${data.storage || '--'}`;
  els.kpiAnswered.textContent = String(stats.answered ?? 0);
  els.kpiDeflection.textContent = `${stats.deflection_rate ?? 0}% deflection`;
  els.kpiEscalated.textContent = String(stats.escalated ?? 0);
  els.kpiDiscord.textContent = `${stats.discord_alerts_sent ?? 0} Discord alerts`;
  els.kpiConfidence.textContent = `${Math.round(Number(stats.avg_confidence ?? 0) * 100)}%`;
  els.kpiLatency.textContent = `${stats.avg_latency_ms ?? 0} ms avg`;

  if (state.logs.length === 0) {
    els.logsTbody.innerHTML = `<tr><td colspan="6" class="empty-cell">No interactions match this filter yet.</td></tr>`;
    return;
  }

  els.logsTbody.innerHTML = state.logs
    .map((log, idx) => {
      const statusBadge =
        log.status === 'escalated'
          ? `<span class="badge badge-amber">Escalated</span>`
          : `<span class="badge badge-emerald">Answered</span>`;
      const sourcesText = Array.isArray(log.sources) && log.sources.length ? log.sources.join(', ') : '—';
      const confPct = `${Math.round(Number(log.confidence || 0) * 100)}%`;
      const shortQ = log.question.length > 52 ? `${log.question.slice(0, 52)}...` : log.question;

      return `
        <tr data-log-index="${idx}">
          <td class="mono">${escapeHtml(formatTime(log.created_at))}</td>
          <td>${statusBadge}</td>
          <td>${escapeHtml(shortQ)}</td>
          <td class="mono">${escapeHtml(sourcesText)}</td>
          <td class="mono">${escapeHtml(confPct)}</td>
          <td class="mono">${escapeHtml(log.ticket_id || '—')}</td>
        </tr>
      `;
    })
    .join('');
}

async function refreshLogs() {
  try {
    const res = await fetch(`/api/logs?limit=50&status=${encodeURIComponent(state.filterStatus)}`);
    const data = await res.json();
    if (res.ok && data.ok) {
      renderLogs(data);
    }
  } catch (err) {
    showToast(`Failed to load audit logs: ${err.message}`, true);
  }
}

function showDetail(log) {
  els.detailTitle.textContent = log.ticket_id
    ? `Receipt #${log.id} — Ticket ${log.ticket_id}`
    : `Receipt #${log.id} — Grounded Reply`;

  const sourcesText = Array.isArray(log.sources) && log.sources.length ? log.sources.join(', ') : 'None';
  els.detailContent.innerHTML = `
    <div class="detail-item"><label>Status</label><div>${escapeHtml(log.status.toUpperCase())}</div></div>
    <div class="detail-item"><label>Session / Customer</label><div>${escapeHtml(log.session_id)} • ${escapeHtml(log.customer_email)}</div></div>
    <div class="detail-item"><label>Confidence / Top Retrieval</label><div>${Math.round(Number(log.confidence || 0) * 100)}% / ${Number(log.top_retrieval_score || 0).toFixed(3)}</div></div>
    <div class="detail-item"><label>Discord / Latency</label><div>${log.discord_notified ? 'Alert Sent' : 'Not Sent'} • ${log.latency_ms} ms</div></div>
    <div class="detail-item detail-item-full"><label>Cited Sources</label><div class="mono">${escapeHtml(sourcesText)}</div></div>
    ${log.handoff_reason ? `<div class="detail-item detail-item-full"><label>Handoff Reason</label><div>${escapeHtml(log.handoff_reason)}</div></div>` : ''}
    <div class="detail-item detail-item-full"><label>Customer Question</label><div>${escapeHtml(log.question)}</div></div>
    <div class="detail-item detail-item-full"><label>Agent Response</label><div>${escapeHtml(log.answer)}</div></div>
  `;
  els.detailDrawer.classList.remove('hidden');
}

async function syncKnowledgeBase() {
  els.btnSyncKb.disabled = true;
  const origText = els.btnSyncKb.textContent;
  els.btnSyncKb.textContent = 'Syncing...';
  try {
    const res = await fetch('/api/ingest', { method: 'POST' });
    const data = await res.json();
    if (!res.ok || data.ok === false) {
      showToast(data.error || 'Knowledge sync failed', true);
      if (data.hint) showToast(data.hint, true);
    } else {
      const count = data.indexed_chunks ?? 0;
      const files = Array.isArray(data.sources) ? data.sources.join(', ') : '';
      showToast(`Indexed ${count} chunks into Qdrant (${files})`);
      await refreshHealth();
    }
  } catch (err) {
    showToast(`Sync failed: ${err.message}`, true);
  } finally {
    els.btnSyncKb.disabled = false;
    els.btnSyncKb.textContent = origText;
  }
}

async function openDocsModal() {
  els.docsModal.classList.remove('hidden');
  els.docsBody.textContent = 'Loading knowledge base documents...';
  try {
    const res = await fetch('/api/knowledge');
    const docs = await res.json();
    if (!Array.isArray(docs) || docs.length === 0) {
      els.docsBody.textContent = 'No markdown documents found in knowledge folder.';
      return;
    }
    els.docsBody.innerHTML = docs
      .map(
        (d) => `
        <div class="doc-card">
          <div class="doc-card-head">
            <strong class="mono">${escapeHtml(d.filename)}</strong>
            <span class="badge badge-muted">${escapeHtml(d.bytes)} bytes</span>
          </div>
          <pre>${escapeHtml(d.content)}</pre>
        </div>`
      )
      .join('');
  } catch (err) {
    els.docsBody.textContent = `Error loading docs: ${err.message}`;
  }
}

function wireEvents() {
  els.chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    sendMessage(els.chatInput.value);
  });

  document.querySelectorAll('.chip[data-prompt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sendMessage(btn.getAttribute('data-prompt'));
    });
  });

  els.btnNewSession.addEventListener('click', () => {
    state.sessionId = generateSessionId();
    updateSessionUI();
    showToast(`Started new session: ${state.sessionId}`);
  });

  els.btnSyncKb.addEventListener('click', syncKnowledgeBase);
  els.btnRefreshLogs.addEventListener('click', () => {
    refreshLogs();
    refreshHealth();
  });

  els.btnClearLogs.addEventListener('click', async () => {
    if (!confirm('Clear all reliability audit logs?')) return;
    try {
      const res = await fetch('/api/logs', { method: 'DELETE' });
      const data = await res.json();
      if (res.ok && data.ok) {
        els.detailDrawer.classList.add('hidden');
        await refreshLogs();
        showToast(`Cleared ${data.deleted} audit log entries.`);
      }
    } catch (err) {
      showToast(`Failed to clear logs: ${err.message}`, true);
    }
  });

  document.querySelectorAll('.filter-pill[data-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.filter-pill').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.filterStatus = btn.getAttribute('data-filter') || 'all';
      refreshLogs();
    });
  });

  els.logsTbody.addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-log-index]');
    if (!tr) return;
    const idx = Number(tr.getAttribute('data-log-index'));
    const log = state.logs[idx];
    if (log) showDetail(log);
  });

  els.btnCloseDetail.addEventListener('click', () => {
    els.detailDrawer.classList.add('hidden');
  });

  els.btnDocs.addEventListener('click', openDocsModal);
  els.btnCloseDocs.addEventListener('click', () => els.docsModal.classList.add('hidden'));
  els.docsModal.addEventListener('click', (e) => {
    if (e.target === els.docsModal) els.docsModal.classList.add('hidden');
  });
}

updateSessionUI();
wireEvents();
refreshHealth();
refreshLogs();
setInterval(refreshHealth, 15000);
