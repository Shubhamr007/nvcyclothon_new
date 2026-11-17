export const isActiveJob = (job) => ['queued', 'processing'].includes(job?.status);
export function applyJobEvent(jobs, event) {
  if (event?.type !== 'jobs') return jobs;
  const id = event.id || event.data?.id;
  if (!id) return jobs;
  const existing = jobs.find((job) => job.id === id);
  const data = event.data || {};
  const status = data.status || ({ started: 'processing', progress: 'processing' }[event.action]) || event.action;
  const next = { ...existing, ...data, id, status,
    error_message: data.error || existing?.error_message,
    updated_at: data.updated_at || new Date().toISOString() };
  return [next, ...jobs.filter((job) => job.id !== id)].slice(0, 50);
}
