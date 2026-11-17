const TERMINAL = new Set(['completed', 'failed', 'cancelled']);

/** Follow one explicitly started job; live progress plus a slow, visible-tab fallback. */
export function watchJob({ jobId, readJob, onProgress = () => {}, timeoutMs = 120000,
  isVisible = () => document.visibilityState !== 'hidden',
  subscribe = (callback) => {
    const handler = ({ detail }) => callback(detail);
    window.addEventListener('nv:admin-sync', handler);
    return () => window.removeEventListener('nv:admin-sync', handler);
  } }) {
  return new Promise((resolve, reject) => {
    let settled = false, reading = false, finalReadQueued = false;
    let lastEventAt = Date.now(), unsubscribe, interval, deadline;
    const finish = (error, job) => {
      if (settled) return;
      settled = true; clearInterval(interval); clearTimeout(deadline); unsubscribe?.();
      if (error) reject(error); else resolve(job);
    };
    const read = async (final = false) => {
      if (settled) return;
      if (reading) { if (final) finalReadQueued = true; return; }
      reading = true;
      try {
        const job = await readJob(jobId);
        if (settled) return;
        if (!job) throw new Error('The task could not be found.');
        onProgress(job);
        if (job.status === 'completed') finish(null, job);
        else if (TERMINAL.has(job.status)) finish(new Error(job.error_message || `The task was ${job.status}.`));
      } catch (error) { finish(error); }
      finally {
        reading = false;
        if (finalReadQueued && !settled) { finalReadQueued = false; void read(true); }
      }
    };
    unsubscribe = subscribe((event) => {
      if (settled) return;
      if (event?.type === 'sync' && isVisible()) { void read(); return; }
      if (event?.type !== 'jobs' || String(event.id || event.data?.id) !== String(jobId)) return;
      lastEventAt = Date.now();
      const job = { ...event.data, id: jobId, status: event.data?.status || event.action };
      onProgress(job);
      if (TERMINAL.has(job.status)) void read(true);
    });
    interval = setInterval(() => { if (isVisible() && Date.now() - lastEventAt >= 15000) void read(); }, 5000);
    deadline = setTimeout(() => finish(new Error('This task is still running in the background. Follow its progress in Background Tasks.')), timeoutMs);
    void read();
  });
}
