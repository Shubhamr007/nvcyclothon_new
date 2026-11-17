import test from 'node:test';
import assert from 'node:assert/strict';
import { scrollToHashWhenReady } from '../src/components/hashScroll.js';
import { eventCountdown, registrationMomentum } from '../src/features/cyclothon/eventUrgency.js';

function navigationFixture({ reducedMotion = false } = {}) {
  let target, mutation, timeout, frame;
  let disconnected = false, cancelled = false;
  const calls = [];
  const element = { scrollIntoView: (options) => calls.push(options), hasAttribute: () => false, setAttribute: () => {}, focus: () => calls.push('focused') };
  const cleanup = scrollToHashWhenReady({ hash: '#contact', reducedMotion,
    document: { getElementById: () => target }, observe: (callback) => { mutation = callback; return { disconnect: () => { disconnected = true; } }; },
    schedule: (callback) => { frame = callback; return 1; }, cancel: () => { cancelled = true; },
    setTimer: (callback) => { timeout = callback; return 2; }, clearTimer: () => {},
  });
  return { calls, cleanup, appear: () => { target = element; mutation(); }, runFrame: () => frame?.(), expire: () => timeout(), disconnected: () => disconnected, cancelled: () => cancelled };
}
test('Contact waits for a lazy-rendered section, then scrolls and focuses it', () => {
  const page = navigationFixture(); assert.equal(page.calls.length, 0);
  page.appear(); page.runFrame();
  assert.deepEqual(page.calls, [{ behavior: 'smooth', block: 'start' }, 'focused']);
  assert(page.disconnected());
});
test('navigation cancellation prevents a late jump to a previous route', () => {
  const page = navigationFixture(); page.appear(); page.cleanup(); page.runFrame();
  assert.equal(page.calls.length, 0); assert(page.cancelled());
});
test('reduced-motion navigation scrolls directly and missing sections stop being observed', () => {
  const page = navigationFixture({ reducedMotion: true }); page.appear(); page.runFrame();
  assert.equal(page.calls[0].behavior, 'auto');
  const missing = navigationFixture(); missing.expire(); assert(missing.disconnected());
});
test('countdown uses the published India event start and never invents an expired deadline', () => {
  const settings = { event_date: '2026-11-22', event_start_time: '5:30 AM' };
  const remaining = eventCountdown(settings, Date.parse('2026-11-21T00:00:00Z'));
  assert.deepEqual(remaining, { days: 1, hours: 0, minutes: 0, seconds: 0, hasStartTime: true });
  assert.equal(eventCountdown(settings, Date.parse('2026-11-23T00:00:00Z')), null);
  assert.equal(eventCountdown({ event_date: 'invalid' }), null);
});
test('urgency uses event-level places and the API pricing tier, without fabricated availability', () => {
  const settings = { registration_open: true, early_bird_limit: 50, registration_availability: { registration_open: true, event_capacity: 500, available_slots: 120, registered: 40, categories: { road: { price_type: 'early_bird', available_slots: 90 } } } };
  assert.deepEqual(registrationMomentum(settings), { closed: false, available: 120, capacity: 500, reservedPercent: 76, earlyBird: true, earlyBirdRemaining: 10 });
  const offline = registrationMomentum({}); assert.equal(offline.available, null); assert.equal(offline.reservedPercent, null); assert.equal(offline.earlyBird, false);
  assert.equal(registrationMomentum({ ...settings, registration_open: false }).earlyBird, false);
  assert.equal(registrationMomentum({ registration_availability: { event_capacity: 100, available_slots: null } }).available, null);
});
