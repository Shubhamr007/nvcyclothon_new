const FALLBACK_MS = 30000;
const MAX_FALLBACK_MS = 120000;
const BATCH_MS = 500;
const MIN_REFRESH_MS = 2000;

export function needsDashboardRefresh(event) {
  if (['connection', 'rag'].includes(event?.type)) return false;
  if (event?.type === 'jobs') return ['completed', 'failed', 'cancelled'].includes(event.action);
  return true;
}

/** Stable lifecycle outside React renders; one stream, one status request, one data refresh. */
export function createAdminSyncController({ connect, readStatus, refresh, broadcast = () => {},
  onStatus = () => {}, onSynced = () => {}, isVisible = () => true,
  subscribeVisibility = () => () => {}, cursor = {} }) {
  let active = false, stream = null, connected = false;
  let pollTimer, reconnectTimer, refreshTimer, unsubscribe;
  let revision = Number.isFinite(cursor.revision) ? cursor.revision : null;
  let serverId = cursor.serverId || null, retries = 0, pollDelay = FALLBACK_MS;
  let statusRequest = null, refreshRequest = null, pendingEvent = null;
  let lastRefreshAt = -Infinity;
  const visible = () => active && isVisible();
  const reportStatus = () => onStatus(!visible() ? 'disconnected' : refreshRequest ? 'syncing' : connected ? 'connected' : 'polling');
  const clearTimers = () => {
    clearTimeout(pollTimer); clearTimeout(reconnectTimer); clearTimeout(refreshTimer);
    pollTimer = reconnectTimer = refreshTimer = undefined;
  };

  function scheduleRefresh(event) {
    const types = new Set([...(pendingEvent?.types || (pendingEvent ? [pendingEvent.type] : [])), ...(event.types || [event.type])]);
    pendingEvent = { ...event, types: [...types] };
    if (!visible() || refreshRequest || refreshTimer) return;
    const delay = Math.max(BATCH_MS, lastRefreshAt + MIN_REFRESH_MS - Date.now());
    refreshTimer = setTimeout(() => { refreshTimer = undefined; void flush().catch(() => {}); }, delay);
  }

  async function flush() {
    if (!active) return;
    if (refreshRequest) return refreshRequest;
    clearTimeout(refreshTimer); refreshTimer = undefined;
    const event = pendingEvent || { type: 'manual', action: 'refresh', timestamp: Date.now() };
    pendingEvent = null;
    lastRefreshAt = Date.now();
    refreshRequest = Promise.resolve().then(() => refresh(event));
    reportStatus();
    try {
      await refreshRequest;
      if (active) onSynced(event);
    } finally {
      refreshRequest = null;
      if (active) { reportStatus(); if (pendingEvent) scheduleRefresh(pendingEvent); }
    }
  }

  function remember(payload, snapshot = false) {
    if (!Number.isFinite(payload?.revision)) return false;
    const restarted = serverId && payload.serverId && serverId !== payload.serverId;
    const changed = revision !== null && (restarted || payload.revision !== revision);
    if (!snapshot && !restarted && revision !== null && payload.revision <= revision) return false;
    revision = payload.revision;
    serverId = payload.serverId || serverId;
    cursor.revision = revision; cursor.serverId = serverId;
    if (snapshot && changed) {
      const event = { type: 'sync', action: 'catch_up', timestamp: Date.now() };
      broadcast(event); scheduleRefresh(event);
    }
    return true;
  }

  function schedulePoll() {
    if (!visible() || connected || pollTimer) return;
    pollTimer = setTimeout(() => { pollTimer = undefined; void poll(); }, pollDelay);
  }

  async function poll() {
    if (!visible() || connected || statusRequest) return;
    const request = Promise.resolve().then(readStatus);
    statusRequest = request;
    try {
      const payload = await request;
      if (visible() && !connected) {
        const noBaseline = revision === null;
        remember(payload, true);
        if (noBaseline) { const event = { type: 'sync', action: 'catch_up', timestamp: Date.now() }; broadcast(event); scheduleRefresh(event); }
      }
      pollDelay = FALLBACK_MS;
    } catch { pollDelay = Math.min(MAX_FALLBACK_MS, pollDelay * 2); }
    finally { if (statusRequest === request) statusRequest = null; schedulePoll(); }
  }

  function openStream() {
    if (!visible() || stream) return;
    const current = connect();
    stream = current;
    current.onopen = () => {
      if (!active || stream !== current) return;
      connected = true; retries = 0; pollDelay = FALLBACK_MS;
      clearTimeout(pollTimer); pollTimer = undefined;
      reportStatus();
      if (pendingEvent) scheduleRefresh(pendingEvent);
    };
    current.onmessage = (message) => {
      if (!visible() || stream !== current) return;
      let event;
      try { event = JSON.parse(message.data); } catch { return; }
      if (event?.type === 'connection') { remember(event, true); return; }
      if (!remember(event)) return;
      broadcast(event);
      if (needsDashboardRefresh(event)) scheduleRefresh(event);
    };
    current.onerror = () => {
      if (!active || stream !== current) return;
      current.close(); stream = null; connected = false;
      reportStatus(); schedulePoll();
      const delay = Math.min(30000, 3000 * 2 ** Math.min(retries++, 4));
      reconnectTimer = setTimeout(openStream, delay);
    };
  }

  function visibilityChanged() {
    clearTimers();
    if (!visible()) {
      stream?.close(); stream = null; connected = false; reportStatus();
      return;
    }
    retries = 0; pollDelay = FALLBACK_MS;
    reportStatus(); openStream(); schedulePoll();
    if (pendingEvent) scheduleRefresh(pendingEvent);
  }

  return {
    start() {
      if (active) return;
      active = true;
      unsubscribe = subscribeVisibility(visibilityChanged);
      visibilityChanged();
    },
    stop() {
      active = false; clearTimers(); unsubscribe?.();
      stream?.close(); stream = null; connected = false;
    },
    refreshNow() {
      if (!active) return Promise.resolve();
      if (refreshRequest) return refreshRequest;
      pendingEvent = { type: 'manual', action: 'refresh', timestamp: Date.now() };
      broadcast(pendingEvent);
      return flush();
    },
  };
}
