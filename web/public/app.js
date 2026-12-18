const state = {
  sessionId: generateSessionId(),
  activeTab: 'log',
  filterStatus: 'all',
  searchQuery: '',
  logs: [],
  stats: {},
  docs: [],
  activeDocFilename: null,
  busy: false
};

const els = {
  pillN8n: document.getElementById('pillN8n'),
  pillQdrant: document.getElementById('pillQdrant'),
  pillDb: document.getElementById('pillDb'),
  sessionLabel: document.getElementById('sessionLabel'),
  btnNewSession: document.getElementById('btnNewSession'),
  btnSyncKb: document.getElementById('btnSyncKb'),
  btnRefreshLogs: document.getElementById('btnRefreshLogs'),
  btnClearLogs: document.getElementById('btnClearLogs'),
  btnRefreshQueue: document.getElementById('btnRefreshQueue'),
  chatThread: document.getElementById('chatThread'),
  chatForm: document.getElementById('chatForm'),
  chatInput: document.getElementById('chatInput'),
  customerEmail: document.getElementById('customerEmail'),
  btnSend: document.getElementById('btnSend'),
  queueCounter: document.getElementById('queueCounter'),
  kpiTotal: document.getElementById('kpiTotal'),
  kpiStorage: document.getElementById('kpiStorage'),
  kpiAnswered: document.getElementById('kpiAnswered'),
  kpiDeflection: document.getElementById('kpiDeflection'),
  kpiEscalated: document.getElementById('kpiEscalated'),
  kpiDiscord: document.getElementById('kpiDiscord'),
  kpiSaved: document.getElementById('kpiSaved'),
  kpiLatency: document.getElementById('kpiLatency'),
  deflectionTextLeft: document.getElementById('deflectionTextLeft'),
  deflectionTextRight: document.getElementById('deflectionTextRight'),
  deflectionFillOk: document.getElementById('deflectionFillOk'),
  deflectionFillEsc: document.getElementById('deflectionFillEsc'),
  logSearch: document.getElementById('logSearch'),
  logsTbody: document.getElementById('logsTbody'),
  detailDrawer: document.getElementById('detailDrawer'),
  detailTitle: document.getElementById('detailTitle'),
  detailContent: document.getElementById('detailContent'),
  btnCloseDetail: document.getElementById('btnCloseDetail'),
  queueList: document.getElementById('queueList'),
  docTabs: document.getElementById('docTabs'),
  kbEditor: document.getElementById('kbEditor'),
  btnSaveReindex: document.getElementById('btnSaveReindex'),
  btnNewDocToggle: document.getElementById('btnNewDocToggle'),
  newDocForm: document.getElementById('newDocForm'),
  newDocFilename: document.getElementById('newDocFilename'),
  btnCancelNewDoc: document.getElementById('btnCancelNewDoc'),
  chunkCountLabel: document.getElementById('chunkCountLabel'),
  qdrantChunksList: document.getElementById('qdrantChunksList'),
  btnRefreshChunks: document.getElementById('btnRefreshChunks'),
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
  els.sessionLabel.textContent = state.sessionId;
}

function setPill(el, statusClass, text) {
  el.className = `pill ${statusClass}`;
  el.innerHTML = `<span class="dot"></span>${escapeHtml(text)}`;
}

function switchOpsTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll('.ops-tab').forEach((btn) => {
    const isActive = btn.getAttribute('data-tab') === tabName;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
  });

  document.getElementById('tabLog').classList.toggle('active', tabName === 'log');
  document.getElementById('tabQueue').classList.toggle('active', tabName === 'queue');
  document.getElementById('tabKb').classList.toggle('active', tabName === 'kb');

  if (tabName === 'kb') {
    loadKnowledgeDocs();
    loadQdrantChunks();
  }
}

async function refreshHealth() {
  try {
    const res = await fetch('/api/health');
    const data = await res.json();
    const s = data.services || {};

    setPill(
      els.pillN8n,
      s.n8n?.online ? 'pill-ok' : 'pill-err',
      s.n8n?.online ? 'n8n: online' : 'n8n: offline'
    );

    if (s.qdrant?.online) {
      const count = Number(s.qdrant.points_count || 0);
      if (s.qdrant.collection_exists && count > 0) {
        setPill(els.pillQdrant, 'pill-ok', `Qdrant KB: ${count} chunks`);
      } else {
        setPill(els.pillQdrant, 'pill-warn', 'Qdrant KB: empty');
      }
    } else {
      setPill(els.pillQdrant, 'pill-err', 'Qdrant: offline');
    }

    setPill(
      els.pillDb,
      s.db?.online ? 'pill-ok' : 'pill-err',
      s.db?.online ? `DB: ${s.db.engine}` : 'DB: offline'
    );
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
      <span>Customer (${escapeHtml(els.customerEmail.value.trim() || 'guest')})</span>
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
      <span class="badge badge-info">Running Embed → Qdrant → Gemini → Guardrail...</span>
    </div>
    <div class="msg-body">Evaluating knowledge base...</div>
  `;
  els.chatThread.appendChild(div);
  scrollChatToBottom();
  return div;
}

function appendAgentMessage(res) {
  const isEscalated = res.status === 'escalated' || Boolean(res.needs_human);
  const confPct = Math.round(Number(res.confidence || 0) * 100);
  const confColor = confPct >= 75 ? '#059669' : confPct >= 40 ? '#d97706' : '#dc2626';
  const latency = Number(res.latency_ms || 0);
  const latencyText = latency >= 1000 ? `${(latency / 1000).toFixed(2)}s` : `${latency}ms`;
  const sources = Array.isArray(res.sources) ? res.sources : [];
  const chunks = Array.isArray(res.retrieved_chunks) ? res.retrieved_chunks : [];

  const statusBadge = isEscalated
    ? `<span class="badge badge-amber">⚠ Escalated${res.ticket_id ? ' • #' + escapeHtml(res.ticket_id) : ''}</span>`
    : `<span class="badge badge-emerald">✓ Verified Grounded Answer</span>`;

  const discordBadge = isEscalated
    ? res.discord_notified
      ? `<span class="badge badge-info">Discord Alert Delivered</span>`
      : `<span class="badge badge-muted">Discord Webhook Not Set</span>`
    : '';

  const sourcesHtml = sources.length
    ? `<div class="source-row"><span class="scenario-label">Sources</span>${sources
        .map(
          (s) =>
            `<button type="button" class="source-tag" data-open-doc="${escapeHtml(s)}" title="Open in Knowledge Base">${escapeHtml(s)}</button>`
        )
        .join('')}</div>`
    : '';

  const handoffHtml = isEscalated && res.handoff_reason
    ? `<div class="handoff-box"><strong>Handoff Reason:</strong> ${escapeHtml(res.handoff_reason)}</div>`
    : '';

  const traceHtml = `
    <div class="trace-strip">
      <span class="trace-step">Embed ✓</span>
      <span class="trace-arrow">→</span>
      <span class="trace-step">Qdrant (${chunks.length} hits) ✓</span>
      <span class="trace-arrow">→</span>
      <span class="trace-step">Gemini JSON ✓</span>
      <span class="trace-arrow">→</span>
      <span class="trace-step ${isEscalated ? 'trace-step-warn' : ''}">${isEscalated ? 'Guardrail: Escalate' : 'Guardrail: Pass ✓'}</span>
      <span class="trace-arrow">→</span>
      <span class="trace-step">Audit Log ✓</span>
      ${isEscalated && res.discord_notified ? '<span class="trace-arrow">→</span><span class="trace-step">Discord ✓</span>' : ''}
    </div>
  `;

  const chunksHtml = chunks.length
    ? chunks
        .map(
          (c) => `
          <div class="evidence-chunk">
            <div class="evidence-chunk-head">
              <span>${escapeHtml(c.source)}</span>
              <span>cosine: ${escapeHtml(c.score)}</span>
            </div>
            <pre>${escapeHtml(c.excerpt)}</pre>
          </div>`
        )
        .join('')
    : '<div class="empty-state" style="padding: 8px 0;">No vectors passed the similarity threshold (0.45).</div>';

  const div = document.createElement('div');
  div.className = `msg msg-agent ${isEscalated ? 'msg-escalated' : 'msg-answered'}`;
  div.innerHTML = `
    <div class="msg-meta">
      <div class="msg-meta-left">${statusBadge}${discordBadge}</div>
      <div class="msg-meta-right">
        <span class="conf-meter" title="Model confidence">
          <span>${confPct}%</span>
          <span class="conf-track"><span class="conf-fill" style="width:${confPct}%;background:${confColor}"></span></span>
        </span>
        <span class="badge badge-muted">${escapeHtml(latencyText)}</span>
      </div>
    </div>
    <div class="msg-body">${escapeHtml(res.answer || 'No response body')}</div>
    ${sourcesHtml}
    ${handoffHtml}
    <details class="evidence-drawer">
      <summary>RAG Evidence &amp; Pipeline Trace (${chunks.length} retrieved chunks)</summary>
      ${traceHtml}
      ${chunksHtml}
    </details>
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

function getFilteredLogs() {
  const q = state.searchQuery.trim().toLowerCase();
  return state.logs.filter((log) => {
    if (state.filterStatus !== 'all' && log.status !== state.filterStatus) return false;
    if (!q) return true;
    const hay = [
      log.question,
      log.ticket_id || '',
      log.customer_email,
      ...(log.sources || [])
    ]
      .join(' ')
      .toLowerCase();
    return hay.includes(q);
  });
}

function renderDashboard(data) {
  const stats = data.stats || {};
  state.stats = stats;
  state.logs = Array.isArray(data.logs) ? data.logs : [];

  const total = Number(stats.total ?? 0);
  const answered = Number(stats.answered ?? 0);
  const escalated = Number(stats.escalated ?? 0);
  const openEsc = Number(stats.open_escalations ?? 0);
  const deflection = Number(stats.deflection_rate ?? 0);
  const escRate = total > 0 ? Number((100 - deflection).toFixed(1)) : 0;

  els.kpiTotal.textContent = String(total);
  els.kpiStorage.textContent = `Storage: ${data.storage || '--'}`;
  els.kpiAnswered.textContent = String(answered);
  els.kpiDeflection.textContent = `${deflection}% deflection`;
  els.kpiEscalated.textContent = String(escalated);
  els.kpiDiscord.textContent = `${openEsc} open • ${stats.discord_alerts_sent ?? 0} Discord`;
  els.kpiSaved.textContent = `${stats.est_minutes_saved ?? 0} min`;
  els.kpiLatency.textContent = `${stats.avg_latency_ms ?? 0} ms avg • ${Math.round(Number(stats.avg_confidence ?? 0) * 100)}% conf`;

  els.deflectionTextLeft.textContent = `Auto-Resolved: ${deflection}%`;
  els.deflectionTextRight.textContent = `Escalated: ${escRate}%`;
  els.deflectionFillOk.style.width = `${total > 0 ? deflection : 0}%`;
  els.deflectionFillEsc.style.width = `${total > 0 ? escRate : 0}%`;

  if (openEsc > 0) {
    els.queueCounter.textContent = String(openEsc);
    els.queueCounter.classList.remove('hidden');
  } else {
    els.queueCounter.classList.add('hidden');
  }

  renderLogTable();
  renderHumanQueue();
}

function renderLogTable() {
  const rows = getFilteredLogs();
  if (rows.length === 0) {
    els.logsTbody.innerHTML = `<tr><td colspan="6" class="empty-cell">No interactions match this filter yet.</td></tr>`;
    return;
  }

  els.logsTbody.innerHTML = rows
    .map((log) => {
      const statusBadge =
        log.status === 'escalated'
          ? log.resolution_status === 'resolved_by_human'
            ? `<span class="badge badge-emerald">Resolved (Human)</span>`
            : `<span class="badge badge-amber">Open Escalation</span>`
          : `<span class="badge badge-emerald">Auto-Resolved</span>`;
      const sourcesText = Array.isArray(log.sources) && log.sources.length ? log.sources.join(', ') : '—';
      const confPct = `${Math.round(Number(log.confidence || 0) * 100)}%`;
      const shortQ = log.question.length > 48 ? `${log.question.slice(0, 48)}...` : log.question;

      return `
        <tr data-log-id="${escapeHtml(log.id)}">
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

function renderHumanQueue() {
  const escalated = state.logs
    .filter((l) => l.status === 'escalated')
    .sort((a, b) => {
      if (a.resolution_status !== b.resolution_status) {
        return a.resolution_status === 'open_escalation' ? -1 : 1;
      }
      return b.id - a.id;
    });

  if (escalated.length === 0) {
    els.queueList.innerHTML = `<div class="empty-state">No escalated tickets yet. Test "Do you ship to Pakistan?" or "My tent arrived torn" to trigger a handoff.</div>`;
    return;
  }

  els.queueList.innerHTML = escalated
    .map((log) => {
      const isResolved = log.resolution_status === 'resolved_by_human';
      const badge = isResolved
        ? `<span class="badge badge-emerald">✓ Resolved by Human</span>`
        : `<span class="badge badge-amber">⚠ Needs Human Review</span>`;
      const discordPill = log.discord_notified
        ? `<span class="badge badge-info">Discord Sent</span>`
        : `<span class="badge badge-muted">Queue Only</span>`;
      const btnHtml = isResolved
        ? `<button type="button" class="btn btn-ghost btn-sm" data-resolve-id="${escapeHtml(log.id)}" data-next-status="open_escalation">Reopen</button>`
        : `<button type="button" class="btn btn-emerald btn-sm" data-resolve-id="${escapeHtml(log.id)}" data-next-status="resolved_by_human">Mark Resolved</button>`;

      return `
        <div class="queue-card ${isResolved ? 'queue-card-resolved' : ''}">
          <div class="queue-card-head">
            <div class="queue-meta">
              ${badge}
              <strong class="mono">${escapeHtml(log.ticket_id || `#${log.id}`)}</strong>
              ${discordPill}
              <span>${escapeHtml(log.customer_email)}</span>
              <span>• ${escapeHtml(formatTime(log.created_at))}</span>
            </div>
          </div>
          <div class="queue-question">${escapeHtml(log.question)}</div>
          ${log.handoff_reason ? `<div class="queue-reason"><strong>Reason:</strong> ${escapeHtml(log.handoff_reason)}</div>` : ''}
          <div class="queue-actions">
            <input
              type="text"
              class="input queue-note-input"
              data-note-for="${escapeHtml(log.id)}"
              value="${escapeHtml(log.resolution_notes || '')}"
              placeholder="Add human resolution note (e.g. Sent replacement claim link)..."
            />
            ${btnHtml}
          </div>
        </div>
      `;
    })
    .join('');
}

async function refreshLogs() {
  try {
    const res = await fetch('/api/logs?limit=200&status=all');
    const data = await res.json();
    if (res.ok && data.ok) {
      renderDashboard(data);
    }
  } catch (err) {
    showToast(`Failed to load audit logs: ${err.message}`, true);
  }
}

async function updateTicketResolution(logId, nextStatus, notes) {
  try {
    const res = await fetch(`/api/logs/${encodeURIComponent(logId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        resolution_status: nextStatus,
        resolution_notes: notes
      })
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      showToast(data.error || 'Failed to update ticket', true);
      return;
    }
    showToast(
      nextStatus === 'resolved_by_human'
        ? `Ticket ${data.log.ticket_id || '#' + logId} marked resolved`
        : `Ticket ${data.log.ticket_id || '#' + logId} reopened`
    );
    await refreshLogs();
  } catch (err) {
    showToast(`Error updating ticket: ${err.message}`, true);
  }
}

function showDetail(log) {
  els.detailTitle.textContent = log.ticket_id
    ? `Receipt #${log.id} — Ticket ${log.ticket_id}`
    : `Receipt #${log.id} — Auto-Resolved Reply`;

  const sourcesText = Array.isArray(log.sources) && log.sources.length ? log.sources.join(', ') : 'None';
  els.detailContent.innerHTML = `
    <div class="detail-item"><label>Status / Resolution</label><div>${escapeHtml(log.status.toUpperCase())} (${escapeHtml(log.resolution_status)})</div></div>
    <div class="detail-item"><label>Session / Customer</label><div>${escapeHtml(log.session_id)} • ${escapeHtml(log.customer_email)}</div></div>
    <div class="detail-item"><label>Confidence / Retrieval</label><div>${Math.round(Number(log.confidence || 0) * 100)}% / ${Number(log.top_retrieval_score || 0).toFixed(3)}</div></div>
    <div class="detail-item"><label>Discord / Latency</label><div>${log.discord_notified ? 'Alert Delivered' : 'Not Sent'} • ${log.latency_ms} ms</div></div>
    <div class="detail-item detail-item-full"><label>Cited Sources</label><div class="mono">${escapeHtml(sourcesText)}</div></div>
    ${log.handoff_reason ? `<div class="detail-item detail-item-full"><label>Handoff Reason</label><div>${escapeHtml(log.handoff_reason)}</div></div>` : ''}
    ${log.resolution_notes ? `<div class="detail-item detail-item-full"><label>Human Resolution Notes</label><div>${escapeHtml(log.resolution_notes)}</div></div>` : ''}
    <div class="detail-item detail-item-full"><label>Customer Question</label><div>${escapeHtml(log.question)}</div></div>
    <div class="detail-item detail-item-full"><label>Agent Response</label><div>${escapeHtml(log.answer)}</div></div>
  `;
  els.detailDrawer.classList.remove('hidden');
}

async function syncKnowledgeBase() {
  els.btnSyncKb.disabled = true;
  els.btnSaveReindex.disabled = true;
  const origSyncText = els.btnSyncKb.textContent;
  els.btnSyncKb.textContent = 'Syncing...';
  try {
    const res = await fetch('/api/ingest', { method: 'POST' });
    const data = await res.json();
    if (!res.ok || data.ok === false) {
      showToast(data.error || 'Knowledge sync failed', true);
      if (data.hint) showToast(data.hint, true);
      return false;
    }
    const count = data.indexed_chunks ?? 0;
    const files = Array.isArray(data.sources) ? data.sources.join(', ') : '';
    showToast(`Indexed ${count} chunks into Qdrant (${files})`);
    await refreshHealth();
    if (state.activeTab === 'kb') {
      await loadQdrantChunks();
    }
    return true;
  } catch (err) {
    showToast(`Sync failed: ${err.message}`, true);
    return false;
  } finally {
    els.btnSyncKb.disabled = false;
    els.btnSaveReindex.disabled = false;
    els.btnSyncKb.textContent = origSyncText;
  }
}

async function loadKnowledgeDocs(preferredFilename = null) {
  try {
    const res = await fetch('/api/knowledge');
    const docs = await res.json();
    state.docs = Array.isArray(docs) ? docs : [];

    if (state.docs.length === 0) {
      els.docTabs.innerHTML = '';
      els.kbEditor.value = '';
      return;
    }

    const targetName =
      preferredFilename && state.docs.some((d) => d.filename === preferredFilename)
        ? preferredFilename
        : state.activeDocFilename && state.docs.some((d) => d.filename === state.activeDocFilename)
        ? state.activeDocFilename
        : state.docs[0].filename;

    selectDocTab(targetName);
  } catch (err) {
    showToast(`Failed to load knowledge docs: ${err.message}`, true);
  }
}

function selectDocTab(filename) {
  state.activeDocFilename = filename;
  els.docTabs.innerHTML = state.docs
    .map(
      (d) =>
        `<button type="button" class="doc-tab ${d.filename === filename ? 'active' : ''}" data-doc-tab="${escapeHtml(d.filename)}">${escapeHtml(d.filename)}</button>`
    )
    .join('');

  const found = state.docs.find((d) => d.filename === filename);
  els.kbEditor.value = found ? found.content : '';
}

async function saveAndReindexDoc() {
  const filename = state.activeDocFilename;
  if (!filename) {
    showToast('Select or create a document first.', true);
    return;
  }
  const content = els.kbEditor.value;
  if (!content.trim()) {
    showToast('Policy document cannot be empty.', true);
    return;
  }

  els.btnSaveReindex.disabled = true;
  const orig = els.btnSaveReindex.textContent;
  els.btnSaveReindex.textContent = 'Saving & Indexing...';
  try {
    const saveRes = await fetch(`/api/knowledge/${encodeURIComponent(filename)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content })
    });
    const saveData = await saveRes.json();
    if (!saveRes.ok || !saveData.ok) {
      showToast(saveData.error || 'Failed to save document', true);
      return;
    }
    await loadKnowledgeDocs(filename);
    await syncKnowledgeBase();
  } catch (err) {
    showToast(`Save error: ${err.message}`, true);
  } finally {
    els.btnSaveReindex.disabled = false;
    els.btnSaveReindex.textContent = orig;
  }
}

async function loadQdrantChunks() {
  try {
    const res = await fetch('/api/qdrant/chunks');
    const data = await res.json();
    const chunks = Array.isArray(data.chunks) ? data.chunks : [];
    els.chunkCountLabel.textContent = String(chunks.length);

    if (chunks.length === 0) {
      els.qdrantChunksList.innerHTML = `<div class="empty-state" style="padding:12px">No indexed chunks in Qdrant yet. Click Sync KB.</div>`;
      return;
    }

    els.qdrantChunksList.innerHTML = chunks
      .map(
        (c) => `
        <div class="qdrant-chunk-card">
          <div class="qdrant-chunk-meta">
            <span>Point #${escapeHtml(c.id)} • ${escapeHtml(c.source)}</span>
            <span>chunk ${escapeHtml(c.chunk_index + 1)}/${escapeHtml(c.total_chunks)}</span>
          </div>
          <pre>${escapeHtml(c.text)}</pre>
        </div>`
      )
      .join('');
  } catch (err) {
    els.qdrantChunksList.innerHTML = `<div class="empty-state">Error loading Qdrant chunks: ${escapeHtml(err.message)}</div>`;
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

  els.chatThread.addEventListener('click', async (e) => {
    const tag = e.target.closest('.source-tag[data-open-doc]');
    if (!tag) return;
    const filename = tag.getAttribute('data-open-doc');
    switchOpsTab('kb');
    await loadKnowledgeDocs(filename);
  });

  els.btnNewSession.addEventListener('click', () => {
    state.sessionId = generateSessionId();
    updateSessionUI();
    showToast(`Started new chat session: ${state.sessionId}`);
  });

  document.querySelectorAll('.ops-tab[data-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      switchOpsTab(tab.getAttribute('data-tab'));
    });
  });

  els.btnSyncKb.addEventListener('click', syncKnowledgeBase);
  els.btnRefreshLogs.addEventListener('click', () => {
    refreshLogs();
    refreshHealth();
  });
  els.btnRefreshQueue.addEventListener('click', refreshLogs);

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
      renderLogTable();
    });
  });

  els.logSearch.addEventListener('input', () => {
    state.searchQuery = els.logSearch.value;
    renderLogTable();
  });

  els.logsTbody.addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-log-id]');
    if (!tr) return;
    const id = Number(tr.getAttribute('data-log-id'));
    const log = state.logs.find((l) => l.id === id);
    if (log) showDetail(log);
  });

  els.btnCloseDetail.addEventListener('click', () => {
    els.detailDrawer.classList.add('hidden');
  });

  els.queueList.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-resolve-id]');
    if (!btn) return;
    const logId = Number(btn.getAttribute('data-resolve-id'));
    const nextStatus = btn.getAttribute('data-next-status');
    const noteInput = els.queueList.querySelector(`input[data-note-for="${logId}"]`);
    const notes = noteInput ? noteInput.value.trim() : '';
    updateTicketResolution(logId, nextStatus, notes);
  });

  els.docTabs.addEventListener('click', (e) => {
    const tab = e.target.closest('.doc-tab[data-doc-tab]');
    if (!tab) return;
    selectDocTab(tab.getAttribute('data-doc-tab'));
  });

  els.btnSaveReindex.addEventListener('click', saveAndReindexDoc);
  els.btnRefreshChunks.addEventListener('click', (e) => {
    e.preventDefault();
    loadQdrantChunks();
  });

  els.btnNewDocToggle.addEventListener('click', () => {
    els.newDocForm.classList.remove('hidden');
    els.newDocFilename.focus();
  });
  els.btnCancelNewDoc.addEventListener('click', () => {
    els.newDocForm.classList.add('hidden');
    els.newDocFilename.value = '';
  });
  els.newDocForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    let filename = els.newDocFilename.value.trim();
    if (!filename.endsWith('.md')) filename += '.md';
    if (!/^[a-z0-9][a-z0-9_-]{0,48}\.md$/i.test(filename)) {
      showToast('Use letters, numbers, hyphens, or underscores ending in .md', true);
      return;
    }
    const title = filename.replace(/\.md$/i, '').replace(/[_-]+/g, ' ');
    const template = `# ${title}\n- Add policy rule here.\n`;
    const res = await fetch(`/api/knowledge/${encodeURIComponent(filename)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: template })
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      showToast(data.error || 'Could not create file', true);
      return;
    }
    els.newDocForm.classList.add('hidden');
    els.newDocFilename.value = '';
    await loadKnowledgeDocs(filename);
    showToast(`Created ${filename} — edit content and click Save & Re-Index Qdrant.`);
  });
}

updateSessionUI();
wireEvents();
refreshHealth();
refreshLogs();
setInterval(refreshHealth, 15000);
