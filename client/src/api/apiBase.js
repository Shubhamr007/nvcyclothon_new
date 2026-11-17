const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/** Local Vite servers proxy /api to port 8000. Keep cookie requests on the page's site. */
export function resolveApiBaseUrl(configuredUrl = '', { development = false, pageOrigin } = {}) {
  const configured = String(configuredUrl).replace(/\/$/, '');
  if (!development || !configured || !pageOrigin) return configured;
  try {
    const target = new URL(configured);
    const page = new URL(pageOrigin);
    if (LOOPBACK_HOSTS.has(target.hostname) && LOOPBACK_HOSTS.has(page.hostname) &&
        target.port === '8000' && target.pathname === '/' && !target.search && !target.hash &&
        !target.username && !target.password) return '';
  } catch { /* Leave nonstandard/relative configuration unchanged. */ }
  return configured;
}
