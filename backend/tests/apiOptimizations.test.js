const { listBackgroundJobs } = require('../src/db/jobRepository');
let createReadCoalescer, watchJob, refreshDomains, applyJobEvent, isActiveJob;
beforeAll(async () => {
  ({ createReadCoalescer } = await import('../../client/src/api/readCoalescer.js'));
  ({ watchJob } = await import('../../client/src/api/watchJob.js'));
  ({ refreshDomains } = await import('../../client/src/features/admin/hooks/refreshDomains.js'));
  ({ applyJobEvent, isActiveJob } = await import('../../client/src/features/admin/components/jobState.js'));
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

it('deduplicates concurrent reads without caching old completed responses', async () => {
  const reads = createReadCoalescer();
  const load = vi.fn().mockResolvedValue({ value: 1 });
  await Promise.all([reads.read('same-session:path', load), reads.read('same-session:path', load)]);
  expect(load).toHaveBeenCalledTimes(1);
  await reads.read('same-session:path', load);
  expect(load).toHaveBeenCalledTimes(2);
});

it('invalidates reads after mutations and keeps credentials isolated', async () => {
  const reads = createReadCoalescer();
  let resolve;
  const load = vi.fn().mockImplementationOnce(() => new Promise((r) => { resolve = r; })).mockResolvedValue('fresh');
  const stale = reads.read('token-a:path', load);
  await Promise.resolve(); reads.invalidate();
  expect(await reads.read('token-a:path', load)).toBe('fresh');
  expect(await reads.read('token-b:path', load)).toBe('fresh');
  resolve('old'); await stale;
  expect(load).toHaveBeenCalledTimes(3);
});

it('selects only active job summaries and excludes request/result payloads', async () => {
  const repository = { tables: { background_jobs: [
    { id: 'old-complete', status: 'completed', created_at: '2026-01-01', payload: { secret: true } },
    { id: 'old-failed', status: 'failed', created_at: '2026-01-02' },
    { id: 'active', status: 'processing', created_at: '2026-01-03', payload: { secret: true }, result: { huge: true } },
  ] } };
  const jobs = await listBackgroundJobs(repository, { status: 'active', summary: true });
  expect(jobs.map((job) => job.id)).toEqual(['active']);
  expect(jobs[0]).not.toHaveProperty('payload'); expect(jobs[0]).not.toHaveProperty('result');
});

it('projects lightweight columns and uses the status index filter in PostgreSQL', async () => {
  const query = vi.fn().mockResolvedValue({ rows: [] });
  await listBackgroundJobs({ pool: { query } }, { status: 'active', summary: true });
  const sql = query.mock.calls[0][0];
  expect(sql).toContain("status IN ('queued', 'processing')");
  expect(sql).not.toContain('SELECT *'); expect(sql).not.toContain('payload');
});

it('does not reload unrelated datasets for a registration or finance change', () => {
  expect(refreshDomains({ types: ['registrations', 'analytics'] })).toMatchObject({ registrations: true, analytics: true, partners: false, vendors: false });
  expect(refreshDomains({ type: 'finance' })).toMatchObject({ registrations: false, analytics: false, capacity: false });
  expect(refreshDomains({ type: 'manual' })).toMatchObject({ registrations: true, analytics: true, partners: true });
});

it('updates live jobs locally without resurrecting completed tasks as active', () => {
  const queued = applyJobEvent([], { type: 'jobs', id: 'one', action: 'queued', data: { progress: 0 } });
  const completed = applyJobEvent(queued, { type: 'jobs', id: 'one', action: 'completed', data: { progress: 100 } });
  expect(completed).toHaveLength(1); expect(completed.filter(isActiveJob)).toEqual([]);
});

it('uses live progress without repeated detail reads and fetches final results once', async () => {
  vi.useFakeTimers();
  let listener;
  const unsubscribe = vi.fn();
  const readJob = vi.fn().mockResolvedValueOnce({ id: 'one', status: 'processing', progress: 0 })
    .mockResolvedValueOnce({ id: 'one', status: 'completed', progress: 100, result: { sent_ids: [1] } });
  const progress = vi.fn();
  const result = watchJob({ jobId: 'one', readJob, onProgress: progress, isVisible: () => true,
    subscribe: (fn) => { listener = fn; return unsubscribe; } });
  await vi.advanceTimersByTimeAsync(0);
  for (let value = 1; value <= 5; value++) {
    listener({ type: 'jobs', id: 'one', action: 'progress', data: { status: 'processing', progress: value * 10 } });
    await vi.advanceTimersByTimeAsync(5000);
  }
  expect(readJob).toHaveBeenCalledTimes(1);
  listener({ type: 'jobs', id: 'one', action: 'completed', data: { status: 'completed' } });
  expect((await result).result.sent_ids).toEqual([1]);
  expect(readJob).toHaveBeenCalledTimes(2); expect(unsubscribe).toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it('does not poll a tracked job in a hidden tab or report a timeout as success', async () => {
  vi.useFakeTimers();
  const readJob = vi.fn().mockResolvedValue({ status: 'processing' });
  const result = watchJob({ jobId: 'one', readJob, timeoutMs: 20000, isVisible: () => false, subscribe: () => () => {} });
  const rejection = expect(result).rejects.toThrow('still running in the background');
  await vi.advanceTimersByTimeAsync(20000); await rejection;
  expect(readJob).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
});

it('avoids idle capacity polling while retaining expiry and network-recovery checks', async () => {
  const { capacityRefreshDelay, shouldRefreshOnReturn } = await import('../../client/src/api/refreshPolicy.js');
  const now = Date.parse('2026-11-15T12:00:00Z');
  expect(capacityRefreshDelay({ now })).toBe(12 * 60 * 60 * 1000);
  expect(capacityRefreshDelay({ now, paymentHolds: 1 })).toBe(60000);
  expect(capacityRefreshDelay({ now, failures: 5 })).toBe(300000);
  expect(shouldRefreshOnReturn(now, now + 100)).toBe(false);
  expect(shouldRefreshOnReturn(now, now + 30000)).toBe(true);
});
