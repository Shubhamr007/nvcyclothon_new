export const shouldRefreshOnReturn = (lastAttempt, now = Date.now()) => now - lastAttempt >= 30000;

export function capacityRefreshDelay({ paymentHolds = 0, failures = 0, now = Date.now() } = {}) {
  if (failures) return Math.min(300000, 60000 * 2 ** Math.min(failures - 1, 3));
  if (paymentHolds > 0) return 60000;
  const midnight = new Date(now); midnight.setUTCHours(24, 0, 0, 0);
  return Math.max(1000, midnight.getTime() - now);
}
