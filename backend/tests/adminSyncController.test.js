let createController, needsDashboardRefresh;
beforeAll(async () => {
  const module = await import('../../client/src/features/admin/hooks/adminSyncController.js');
  createController = module.createAdminSyncController;
  needsDashboardRefresh = module.needsDashboardRefresh;
});
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

function setup(overrides = {}) {
  const streams = [];
  let visible = true, visibility;
  const readStatus = vi.fn().mockResolvedValue({ serverId: 'server-1', revision: 1 });
  const refresh = vi.fn().mockResolvedValue(undefined);
  const broadcast = vi.fn(), onStatus = vi.fn();
  const connect = vi.fn(() => { const stream = { close: vi.fn() }; streams.push(stream); return stream; });
  const controller = createController({ connect, readStatus, refresh, broadcast, onStatus,
    isVisible: () => visible,
    subscribeVisibility: (fn) => { visibility = fn; return vi.fn(); }, ...overrides });
  const send = (event, stream = streams.at(-1)) => stream.onmessage({ data: JSON.stringify(event) });
  const open = (revision = 1, serverId = 'server-1') => {
    streams.at(-1).onopen(); send({ type: 'connection', revision, serverId });
  };
  controller.start();
  return { controller, connect, streams, readStatus, refresh, broadcast, onStatus, send, open,
    setVisible: (value) => { visible = value; visibility(); } };
}

it('keeps one live stream and makes no periodic status or data requests while connected', async () => {
  const app = setup(); app.open();
  await vi.advanceTimersByTimeAsync(300000);
  expect(app.connect).toHaveBeenCalledTimes(1);
  expect(app.readStatus).not.toHaveBeenCalled();
  expect(app.refresh).not.toHaveBeenCalled();
  app.controller.stop();
});

it('batches a burst of mutation events into one refresh and ignores duplicates', async () => {
  const app = setup(); app.open();
  for (let revision = 2; revision <= 40; revision++) app.send({ type: 'registrations', revision, serverId: 'server-1' });
  app.send({ type: 'analytics', revision: 40, serverId: 'server-1' });
  await vi.advanceTimersByTimeAsync(500);
  expect(app.refresh).toHaveBeenCalledTimes(1);
  expect(app.broadcast).toHaveBeenCalledTimes(39);
  expect(app.connect).toHaveBeenCalledTimes(1);
  app.controller.stop();
});

it('does not overlap refreshes and limits follow-up loads during sustained changes', async () => {
  let resolve;
  const refresh = vi.fn().mockImplementationOnce(() => new Promise((r) => { resolve = r; })).mockResolvedValue(undefined);
  const app = setup({ refresh }); app.open();
  app.send({ type: 'registrations', revision: 2 });
  await vi.advanceTimersByTimeAsync(500);
  app.send({ type: 'registrations', revision: 3 });
  await vi.advanceTimersByTimeAsync(1000);
  expect(refresh).toHaveBeenCalledTimes(1);
  resolve(); await vi.advanceTimersByTimeAsync(1000);
  expect(refresh).toHaveBeenCalledTimes(2);
  app.controller.stop();
});

it('broadcasts job progress without fetching dashboard data; refreshes on completion', async () => {
  const app = setup(); app.open();
  app.send({ type: 'jobs', action: 'progress', revision: 2 });
  app.send({ type: 'rag', action: 'refreshed', revision: 3 });
  await vi.advanceTimersByTimeAsync(1000);
  expect(app.broadcast).toHaveBeenCalledTimes(2);
  expect(app.refresh).not.toHaveBeenCalled();
  app.send({ type: 'jobs', action: 'completed', revision: 4 });
  await vi.advanceTimersByTimeAsync(500);
  expect(app.refresh).toHaveBeenCalledTimes(1);
  app.controller.stop();
});

it('polls only during an outage, backs off reconnects, and stops polling after recovery', async () => {
  const app = setup(); app.streams[0].onerror();
  await vi.advanceTimersByTimeAsync(3000);
  expect(app.connect).toHaveBeenCalledTimes(2);
  app.streams[1].onerror();
  await vi.advanceTimersByTimeAsync(27000);
  expect(app.readStatus).toHaveBeenCalledTimes(1);
  app.open();
  await vi.advanceTimersByTimeAsync(90000);
  expect(app.readStatus).toHaveBeenCalledTimes(1);
  app.controller.stop();
});

it('pauses network work in hidden tabs and catches up when returning', async () => {
  const app = setup(); app.open(5);
  app.setVisible(false);
  await vi.advanceTimersByTimeAsync(300000);
  expect(app.readStatus).not.toHaveBeenCalled();
  expect(app.connect).toHaveBeenCalledTimes(1);
  expect(app.streams[0].close).toHaveBeenCalledTimes(1);
  app.setVisible(true); app.open(9);
  await vi.advanceTimersByTimeAsync(500);
  expect(app.refresh).toHaveBeenCalledTimes(1);
  app.controller.stop();
});

it('detects backend restarts even when revision goes backwards', async () => {
  const app = setup(); app.open(100, 'old-server');
  app.streams[0].onerror();
  await vi.advanceTimersByTimeAsync(3000);
  app.open(1, 'restarted-server');
  await vi.advanceTimersByTimeAsync(500);
  expect(app.refresh).toHaveBeenCalledTimes(1);
  app.controller.stop();
});

it('does not overlap slow status requests or keep timers after logout/unmount', async () => {
  let resolve;
  const readStatus = vi.fn(() => new Promise((r) => { resolve = r; }));
  const app = setup({ readStatus }); app.streams[0].onerror();
  await vi.advanceTimersByTimeAsync(90000);
  expect(readStatus).toHaveBeenCalledTimes(1);
  app.controller.stop();
  resolve({ serverId: 'server-1', revision: 2 });
  await vi.advanceTimersByTimeAsync(300000);
  expect(app.refresh).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it('keeps manual refresh available and deduplicates simultaneous clicks', async () => {
  let resolve;
  const refresh = vi.fn(() => new Promise((r) => { resolve = r; }));
  const app = setup({ refresh }); app.open();
  const first = app.controller.refreshNow(), second = app.controller.refreshNow();
  await vi.advanceTimersByTimeAsync(0);
  expect(refresh).toHaveBeenCalledTimes(1);
  resolve(); await Promise.all([first, second]);
  expect(needsDashboardRefresh({ type: 'jobs', action: 'progress' })).toBe(false);
  app.controller.stop();
});

it('preserves change cursors across token renewal without unconditional data reloads', async () => {
  const cursor = {};
  const first = setup({ cursor }); first.open(10); first.controller.stop();
  const same = setup({ cursor }); same.open(10);
  await vi.advanceTimersByTimeAsync(500);
  expect(same.refresh).not.toHaveBeenCalled(); same.controller.stop();
  const changed = setup({ cursor }); changed.open(12);
  await vi.advanceTimersByTimeAsync(500);
  expect(changed.refresh).toHaveBeenCalledTimes(1); changed.controller.stop();
});
