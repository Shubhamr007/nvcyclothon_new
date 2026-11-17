/** User-facing recovery advice; do not expose raw server/database errors. */
export function sessionRecoveryMessage(error) {
  if (error?.status === 401) return '';
  if (error?.status === 403) return 'Session restoration was blocked by the server. Try signing in again; if this continues, check the configured admin origin.';
  if (error?.status === 404 || error?.code === 'ERR_INVALID_CONTENT_TYPE') {
    return 'The session service could not be reached. Check that the updated backend is running, then retry or sign in.';
  }
  if (!error?.status || [408, 502, 503, 504].includes(error.status)) {
    return 'The server is temporarily unreachable. After it restarts, retry your session or sign in below.';
  }
  return 'Your previous session could not be restored. Retry or sign in below.';
}
