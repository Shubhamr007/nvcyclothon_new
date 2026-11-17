const { EventEmitter } = require('events');
const { AdminEventBus } = require('../src/services/adminEvents');
const { createAdminEventBridge, CHANNEL } = require('../src/services/adminEventBridge');

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
function fakeDatabase() {
  const clients = [];
  const pool = { connect: vi.fn(async () => {
    const client = new EventEmitter();
    client.release = vi.fn();
    client.query = vi.fn(async (sql, params) => {
      if (sql.startsWith('SELECT pg_notify')) for (const listener of clients) {
        if (!listener.release.mock.calls.length) listener.emit('notification', { channel: params[0], payload: params[1] });
      }
      return { rows: [] };
    });
    clients.push(client); return client;
  }) };
  return { pool, clients };
}

it('shares changes across workers with no analytics polling or notification echo', async () => {
  const db = fakeDatabase(), first = new AdminEventBus(), second = new AdminEventBus();
  const a = createAdminEventBridge({ pool: db.pool, bus: first }), b = createAdminEventBridge({ pool: db.pool, bus: second });
  await a.start(); await b.start();
  first.publish({ type: 'registrations', action: 'created', id: 1 });
  first.publish({ type: 'analytics', action: 'updated' });
  await vi.advanceTimersByTimeAsync(100);
  expect(second.getLastEvent().type).toBe('analytics');
  expect(first.getRevision()).toBe(3);
  expect(second.getRevision()).toBe(3);
  expect(db.clients[0].query.mock.calls.filter(([sql]) => sql.startsWith('SELECT pg_notify'))).toHaveLength(1);
  expect(db.clients[1].query.mock.calls.filter(([sql]) => sql.startsWith('SELECT pg_notify'))).toHaveLength(0);
  await a.stop(); await b.stop();
});

it('coalesces registration bursts and sends only bounded non-sensitive job metadata', async () => {
  const db = fakeDatabase(), bus = new AdminEventBus();
  const bridge = createAdminEventBridge({ pool: db.pool, bus }); await bridge.start();
  for (let id = 1; id <= 1000; id++) bus.publish({ type: 'registrations', action: 'checked_in', id, data: { email: 'private@example.test' } });
  bus.publish({ type: 'jobs', action: 'progress', id: 'job-1', data: { progress: 50, secret: 'private', result: 'x'.repeat(10000) } });
  await vi.advanceTimersByTimeAsync(100);
  const calls = db.clients[0].query.mock.calls.filter(([sql]) => sql.startsWith('SELECT pg_notify'));
  expect(calls).toHaveLength(1);
  const [channel, payload] = calls[0][1];
  expect(channel).toBe(CHANNEL);
  expect(Buffer.byteLength(payload)).toBeLessThan(7000);
  expect(payload).not.toContain('private');
  expect(JSON.parse(payload).events).toHaveLength(2);
  await bridge.stop();
});

it('reconnects after connection loss and broadcasts catch-up without leaving timers on shutdown', async () => {
  const db = fakeDatabase(), bus = new AdminEventBus();
  const bridge = createAdminEventBridge({ pool: db.pool, bus, logger: { warn() {} } });
  await bridge.start();
  db.clients[0].emit('error', new Error('socket closed'));
  expect(db.clients[0].release).toHaveBeenCalledWith(true);
  await vi.advanceTimersByTimeAsync(1100);
  expect(db.pool.connect).toHaveBeenCalledTimes(2);
  expect(bus.getLastEvent().action).toBe('catch_up');
  await bridge.stop();
  expect(bus.listenerCount('outbound')).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
});

it('does not put analytics or event data into revision status responses', () => {
  const bus = new AdminEventBus();
  bus.publish({ type: 'jobs', action: 'progress', data: { private: 'x'.repeat(10000) } });
  expect(bus.getSyncStatus()).not.toHaveProperty('analytics');
  expect(bus.getSyncStatus().lastEvent).not.toHaveProperty('data');
  expect(bus.serverId).not.toBe(new AdminEventBus().serverId);
});
