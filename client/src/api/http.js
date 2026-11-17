import { createReadCoalescer } from './readCoalescer';
const adminReads = createReadCoalescer();
const publicReads = createReadCoalescer();

import { resolveApiBaseUrl } from './apiBase';

const API_BASE_URL = resolveApiBaseUrl(import.meta.env.VITE_API_BASE_URL || '', {
  development: import.meta.env.DEV,
  pageOrigin: typeof window !== 'undefined' ? window.location?.origin : undefined,
});
const API_BASE = `${API_BASE_URL.replace(/\/$/, '')}/api`;

export function apiUrl(path) {
  return `${API_BASE}${path}`;
}

export function getRegistrationFollowup(token) {
  return request(`/cyclothon/registrations/follow-up/${encodeURIComponent(token)}`);
}

export function submitRegistrationFollowup(token, payload) {
  return request(`/cyclothon/registrations/follow-up/${encodeURIComponent(token)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function resolveApiAssetUrl(url) {
  if (!url || /^(data:|blob:)/i.test(url)) return url;

  const parsed = new URL(url, API_BASE_URL || window.location.origin);
  const isApiAsset = parsed.pathname === "/api" || parsed.pathname.startsWith("/api/");
  if (!isApiAsset) return url;

  const isLocalApiHost = ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname);
  if (import.meta.env.DEV && (isLocalApiHost || !/^(https?:)?\/\//i.test(url))) {
    // Use Vite's existing /api proxy so local image loads stay same-origin under CSP.
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  }

  const apiOrigin = API_BASE_URL || window.location.origin;
  return new URL(`${parsed.pathname}${parsed.search}${parsed.hash}`, apiOrigin).toString();
}

export class ApiError extends Error {
  constructor(status, message, code = null, rawDetail = null, requestId = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.rawDetail = rawDetail || message;
    this.requestId = requestId;
  }
}

export async function request(path, options = {}) {
  const { timeoutMs = 15000, responseType = "json", headers: providedHeaders, ...fetchOptions } = options;
  const headers = new Headers(providedHeaders || {});
  if (!headers.has("Accept")) headers.set("Accept", responseType === "blob" ? "*/*" : "application/json");
  if (path.startsWith('/admin') && !headers.has('X-Request-ID')) {
    headers.set('X-Request-ID', globalThis.crypto?.randomUUID?.() || `request-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,12)}`);
  }
  const controller = new AbortController();
  let responseRequestId = headers.get("X-Request-ID");
  const relayAbort = () => controller.abort();
  if (options.signal?.aborted) controller.abort();
  else options.signal?.addEventListener("abort", relayAbort, { once: true });
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${API_BASE}${path}`, {
      mode: 'cors',
      credentials: 'omit',
      ...fetchOptions,
      headers,
      signal: controller.signal,
    });
    const requestId = response.headers.get("X-Request-ID") || responseRequestId;
    responseRequestId = requestId;
    if (response.status === 204 || response.status === 205) {
      return null;
    }
    const contentType = response.headers.get("content-type") || "";
    if (contentType.includes("text/html")) {
      throw new ApiError(
        502,
        "The API service returned an HTML response instead of JSON.",
        "ERR_INVALID_CONTENT_TYPE",
        "Unexpected HTML response.",
        requestId
      );
    }
    if (response.ok && responseType === "blob") return await response.blob();
    let body;
    try { body = await response.json(); }
    catch (error) {
      if (error?.name === "AbortError") throw error;
      if (response.ok) throw new ApiError(502, "The server returned an unreadable response.", "ERR_INVALID_RESPONSE", null, requestId);
      body = null;
    }
    if (!response.ok) {
      const detail = body?.detail || "Something went wrong. Please try again.";
      const code = body?.code || null;
      const apiError = new ApiError(response.status, detail, code, detail, body?.request_id || requestId);
      apiError.retryAfter = response.headers.get("Retry-After");
      throw apiError;
    }
    return body;
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }
    if (error.name === 'AbortError') {
      throw new ApiError(408, "The API request timed out.", "ERR_TIMEOUT", "Request aborted or timed out.", responseRequestId);
    }
    if (error instanceof TypeError && String(error.message || "").toLowerCase().includes("failed to fetch")) {
      throw new ApiError(
        0,
        "Unable to reach NV Cyclothon servers. Please check your internet connection.",
        "ERR_NETWORK_OFFLINE",
        error.message,
        responseRequestId
      );
    }
    throw error;
  } finally {
    window.clearTimeout(timeout);
    options.signal?.removeEventListener("abort", relayAbort);
  }
}

export async function createAdminSession(adminKey, username) {
  return request("/admin/session", {
    method: "POST", credentials: 'include',
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ admin_key: adminKey, ...(username ? {username} : {}) }),
  });
}

let sessionRestorePromise;
export function refreshAdminSession() {
  if (!sessionRestorePromise) {
    sessionRestorePromise = request('/admin/session/refresh', {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json' }, body: '{}',
    }).finally(() => { sessionRestorePromise = null; });
  }
  return sessionRestorePromise;
}

export function logoutAdminSession() {
  return request('/admin/session/logout', {
    method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json' }, body: '{}',
  });
}

export async function createCheckinSession(volunteerPin, volunteerName) {
  return request("/checkin/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      volunteer_pin: volunteerPin,
      volunteer_name: volunteerName,
    }),
  });
}

export async function getCheckinStatus() {
  return request("/checkin/status");
}

export async function getSiteSettings() {
  return publicReads.read('settings', () => request('/content/settings', { cache: 'no-store' }));
}

export async function getRegistrationAvailability() {
  return publicReads.read('availability', () => request('/content/registration-availability', { cache: 'no-store' }));
}

export async function updateSiteSettings(accessToken, patch) {
  return adminRequest("/settings", accessToken, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
}

export async function getAdminSettings(accessToken) {
  return adminRequest("/settings", accessToken);
}

export async function createGalleryBatch(accessToken, items) {
  return adminRequest("/gallery/batch", accessToken, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items }),
  });
}

export async function bulkDeleteAdminRecords(accessToken, entity, ids) {
  return adminRequest("/bulk-delete", accessToken, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ entity, ids }),
  });
}

export async function listVolunteers(accessToken) {
  return adminRequest("/volunteers", accessToken);
}

export async function createVolunteer(accessToken, payload) {
  return adminRequest("/volunteers", accessToken, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function updateVolunteer(accessToken, id, payload) {
  return adminRequest(`/volunteers/${id}`, accessToken, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function downloadVolunteerTemplate(accessToken) {
  const blob = await adminDownload("/volunteers/template", accessToken);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "nv-cyclothon-volunteer-template.xlsx";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function bulkUploadVolunteers(accessToken, formData) {
  const authHeader = accessToken ? { Authorization: `Bearer ${accessToken}` } : {};
  const response = await fetch(`${API_BASE}/admin/volunteers/bulk-upload`, {
    method: "POST",
    headers: authHeader,
    body: formData,
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || errorData.message || "Failed to bulk upload volunteers");
  }
  return response.json();
}

export async function sendVolunteerCredentials(accessToken, id) {
  return adminRequest(`/volunteers/${id}/send-credentials`, accessToken, {
    method: "POST",
  });
}

export async function previewVolunteerCertificate(accessToken, id) {
  return adminDownload(`/volunteers/${id}/certificate-preview`, accessToken);
}

export async function sendVolunteerCertificate(accessToken, id) {
  return adminRequest(`/volunteers/${id}/certificate-send`, accessToken, {
    method: "POST",
  });
}

export async function getCommunityPosts() {
  return publicReads.read("community-posts", () => request("/community/posts"));
}

export async function submitCommunityPost(payload) {
  if (payload instanceof FormData) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 30000);
    try {
      const response = await fetch(`${API_BASE}/community/posts`, {
        method: "POST",
        body: payload,
        signal: controller.signal,
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(body?.detail || "We could not accept your submission.");
      }
      return body;
    } finally {
      window.clearTimeout(timeout);
    }
  }

  return request("/community/posts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function listAdminCommunityPosts(accessToken, status = "pending") {
  return adminRequest(`/community/posts?status=${encodeURIComponent(status)}`, accessToken);
}

export async function moderateCommunityPost(accessToken, id, payload) {
  return adminRequest(`/community/posts/${id}/moderate`, accessToken, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function deleteAdminCommunityPost(accessToken, id) {
  return adminRequest(`/community/posts/${id}`, accessToken, {
    method: "DELETE",
  });
}

export async function getAdminCommunityMedia(accessToken, key) {

  const response = await fetch(
    `${API_BASE}/admin/community/media/${encodeURIComponent(key)}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.detail || "Unable to load community image.");
  }
  return response.blob();
}

export function adminRequest(path, accessToken, options = {}) {
  const authHeader = accessToken ? { Authorization: `Bearer ${accessToken}` } : {};
  const execute = () => request(`/admin${path}`, {
    timeoutMs: options.timeoutMs || 45000, ...options,
    headers: { ...authHeader, ...options.headers },
  });
  const method = (options.method || 'GET').toUpperCase();
  if (method !== 'GET') { adminReads.invalidate(); publicReads.invalidate(); return execute(); }
  if (options.signal) return execute();
  return adminReads.read(JSON.stringify([path, accessToken, options.headers || {}]), execute);
}

export function sendRegistrationFollowupLink(accessToken, registrationId) {
  return adminRequest(`/registrations/${registrationId}/follow-up-link`, accessToken, { method: "POST" });
}

export async function uploadAdminProfileImage(accessToken, file) {
  const body = new FormData();
  body.append("image", file);
  const response = await fetch(`${API_BASE}/admin/profile-images`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    body,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new Error(result?.detail || "Unable to upload image.");
  return result;
}

export function checkinRequest(path, accessToken, options = {}) {
  const authHeader = accessToken ? { Authorization: `Bearer ${accessToken}` } : {};
  return request(`/checkin${path}`, {
    ...options,
    headers: { ...authHeader, ...options.headers },
  });
}

export async function adminDownload(path, accessToken) {
  return request(`/admin${path}`, {
    responseType:"blob", timeoutMs:60000,
    headers: accessToken ? {Authorization:`Bearer ${accessToken}`} : {},
  });
}

// --- Partner API ---
export async function getPartnerTiers() {
  return request('/partners/tiers');
}

export async function submitPartnerApplication(payload) {
  if (payload instanceof FormData) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 30000);
    try {
      const response = await fetch(`${API_BASE}/partners/applications`, {
        method: 'POST',
        body: payload,
        signal: controller.signal,
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.detail || 'Unable to submit partner application.');
      return body;
    } finally {
      window.clearTimeout(timeout);
    }
  }

  return request('/partners/applications', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function getApprovedPartners() {
  return request('/partnerships/approved');
}

export async function getPartnerApplicationStatus(ref) {
  return request(`/partnerships/applications/${encodeURIComponent(ref)}`);
}

export async function verifyPartnerPayment(id, payload) {
  return request(`/partners/applications/${id}/payment/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

// --- Vendor API ---
export async function getVendorCategories() {
  return request('/vendors/categories');
}

export async function submitVendorApplication(formData) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch(`${API_BASE}/vendors/applications`, {
      method: 'POST',
      body: formData,
      signal: controller.signal,
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(body?.detail || 'Unable to submit vendor application.');
    return body;
  } finally {
    window.clearTimeout(timeout);
  }
}

export async function getVendorApplicationStatus(ref) {
  return request(`/vendors/applications/${encodeURIComponent(ref)}`);
}

export async function verifyVendorPayment(id, payload) {
  return request(`/vendors/applications/${id}/payment/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

// --- Admin Partner/Vendor API ---
export function createAdminPartnerApplication(accessToken, payload) {
  return adminRequest('/partner-applications', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function listAdminPartnerApplications(accessToken, options = {}) {
  const params = new URLSearchParams();
  if (typeof options === 'string' && options) {
    params.set('status', options);
  } else if (options && typeof options === 'object') {
    if (options.status && options.status !== 'all') params.set('status', options.status);
    if (options.search) params.set('search', options.search);
  }
  const qs = params.toString() ? `?${params.toString()}` : '';
  return adminRequest(`/partner-applications${qs}`, accessToken);
}

export function reviewPartnerApplication(accessToken, id, payload) {
  return adminRequest(`/partner-applications/${id}/review`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function getAdminPartnerDeliverables(accessToken, id) {
  return adminRequest(`/partner-applications/${id}/deliverables`, accessToken);
}

export function updateAdminPartnerDeliverable(accessToken, id, deliverableId, payload) {
  return adminRequest(`/partner-applications/${id}/deliverables/${deliverableId}`, accessToken, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function exportAdminPartnersCsv(accessToken) {
  const response = await fetch(`${API_BASE}/admin/partner-applications/export`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) throw new Error('Unable to export partner applications.');
  return response.blob();
}

export async function getAdminPartnerLogo(accessToken, id) {
  const response = await fetch(
    `${API_BASE}/admin/partner-applications/${id}/logo`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.detail || 'Unable to load partner logo.');
  }
  return response.blob();
}

export function listAdminVendorApplications(accessToken, options = {}) {
  const params = new URLSearchParams();
  if (typeof options === 'string' && options) {
    params.set('status', options);
  } else if (options && typeof options === 'object') {
    if (options.status && options.status !== 'all') params.set('status', options.status);
    if (options.search) params.set('search', options.search);
  }
  const qs = params.toString() ? `?${params.toString()}` : '';
  return adminRequest(`/vendor-applications${qs}`, accessToken);
}

export function createAdminVendorApplication(accessToken, payload) {
  return adminRequest('/vendor-applications', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function reviewVendorApplication(accessToken, id, payload) {
  return adminRequest(`/vendor-applications/${id}/review`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function exportAdminVendorsCsv(accessToken) {
  const response = await fetch(`${API_BASE}/admin/vendor-applications/export`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) throw new Error('Unable to export vendor applications.');
  return response.blob();
}

export async function getAdminVendorDocument(accessToken, id) {
  const response = await fetch(
    `${API_BASE}/admin/vendor-applications/${id}/document`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.detail || 'Unable to load vendor document.');
  }
  return response.blob();
}

let aiStatusInFlightPromise = null;
let aiStatusCache = null;
let aiStatusCacheTimestamp = 0;

export function getAdminAiStatus(accessToken) {
  const now = Date.now();
  if (aiStatusCache && now - aiStatusCacheTimestamp < 30000) {
    return Promise.resolve(aiStatusCache);
  }
  if (aiStatusInFlightPromise) {
    return aiStatusInFlightPromise;
  }
  aiStatusInFlightPromise = adminRequest('/ai/status', accessToken)
    .then((data) => {
      aiStatusCache = data;
      aiStatusCacheTimestamp = Date.now();
      return data;
    })
    .finally(() => {
      aiStatusInFlightPromise = null;
    });
  return aiStatusInFlightPromise;
}

export function adminAiModeratePost(accessToken, payload) {
  return adminRequest('/ai/moderate-post', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function adminAiDraftEmail(accessToken, payload) {
  return adminRequest('/ai/draft-email', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function adminAiAnalyticsSummary(accessToken) {
  return adminRequest('/ai/analytics-summary', accessToken, {
    method: 'POST',
  });
}

export function sendAdminEventUpdateEmail(accessToken, payload) {
  return adminRequest('/event-updates/email', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function adminAiCoPilot(accessToken, payload, options = {}) {
  return adminRequest('/ai/copilot', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    timeoutMs: options.timeoutMs || 60000,
    signal: options.signal,
  });
}

// NDJSON events preserve HTTP authentication while progressively delivering the answer.
export async function streamAdminAiCoPilot(accessToken, payload, { signal, onEvent, timeoutMs = 90000 } = {}) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  const abort = () => controller.abort(signal?.reason);
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort, { once: true });
  let reader;
  try {
    const response = await fetch(`${API_BASE}/admin/ai/copilot`, {
      method: 'POST', mode: 'cors', credentials: 'omit',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
      body: JSON.stringify({ ...payload, stream: true }), signal: controller.signal,
    });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new ApiError(response.status, body?.detail || 'Unable to start the assistant.', body?.code);
    }
    if (!response.body || !response.headers.get('content-type')?.includes('application/x-ndjson')) {
      throw new ApiError(502, 'The assistant returned an invalid stream.', 'AI_STREAM_ERROR');
    }
    reader = response.body.getReader();
    const decoder = new TextDecoder();
    let pending = '';
    let result;
    const consume = (line) => {
      if (!line.trim()) return;
      const event = JSON.parse(line);
      if (event.type === 'error') throw new ApiError(503, event.detail, event.code);
      if (event.type === 'done') result = event;
      onEvent?.(event);
    };
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      pending += decoder.decode(value, { stream: true });
      const lines = pending.split('\n');
      pending = lines.pop();
      for (const line of lines) consume(line);
      if (pending.length > 1048576) throw new ApiError(502, 'Invalid assistant stream frame.');
    }
    pending += decoder.decode();
    if (pending.trim()) consume(pending);
    if (!result) throw new ApiError(502, 'The answer was interrupted. Please retry.', 'AI_STREAM_INTERRUPTED');
    return result;
  } catch (error) {
    if (controller.signal.aborted && !signal?.aborted) throw new ApiError(408, 'The assistant request timed out.', 'ERR_TIMEOUT');
    throw error;
  } finally {
    window.clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
    if (reader) { await reader.cancel().catch(() => {}); reader.releaseLock(); }
  }
}

export function adminAiFeedback(accessToken, payload) {
  return adminRequest('/ai/feedback', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function getAdminRagStatus(accessToken) {
  return adminRequest('/ai/rag/status', accessToken);
}

export function searchAdminRagKnowledge(accessToken, payload) {
  return adminRequest('/ai/rag/search', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function listAdminAiConversations(accessToken) {
  return adminRequest('/ai/conversations', accessToken);
}

export function getAdminAiConversation(accessToken, id) {
  return adminRequest(`/ai/conversations/${encodeURIComponent(id)}`, accessToken);
}

export function createAdminAiConversation(accessToken, payload = {}) {
  return adminRequest('/ai/conversations', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function deleteAdminAiConversation(accessToken, id) {
  return adminRequest(`/ai/conversations/${encodeURIComponent(id)}`, accessToken, {
    method: 'DELETE',
  });
}

export function clearAdminAiConversation(accessToken, id) {
  return adminRequest(`/ai/conversations/${encodeURIComponent(id)}/clear`, accessToken, {
    method: 'POST',
  });
}

export function cancelAdminAiMessage(accessToken, id, payload = {}) {
  return adminRequest(`/ai/conversations/${encodeURIComponent(id)}/cancel`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}



export function generateParticipantBibs(accessToken, registrationIds) {
  return adminRequest('/registrations/bibs/generate', accessToken, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ registration_ids: registrationIds }), timeoutMs: 60000,
  });
}

export async function downloadParticipantBibs(accessToken, registrationIds) {
  const response = await fetch(`${API_BASE}/admin/registrations/bibs/pdf`, {
    method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ registration_ids: registrationIds }), signal: AbortSignal.timeout(90000),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new ApiError(response.status, body?.detail || 'Unable to download bib PDF.', body?.code);
  }
  return response.blob();
}
