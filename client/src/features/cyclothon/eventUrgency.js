export function eventCountdown(settings, now = Date.now()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(settings.event_date || '')) return null;
  const match = /^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i.exec(String(settings.event_start_time || '').trim());
  let hour = match ? Number(match[1]) : 0;
  const minute = match ? Number(match[2]) : 0;
  if (match?.[3]) hour = hour % 12 + (match[3].toUpperCase() === 'PM' ? 12 : 0);
  if (hour > 23 || minute > 59) return null;
  const start = Date.parse(`${settings.event_date}T${String(hour).padStart(2,'0')}:${String(minute).padStart(2,'0')}:00+05:30`);
  if (!Number.isFinite(start) || start <= now) return null;
  let seconds = Math.floor((start - now) / 1000);
  const days = Math.floor(seconds / 86400); seconds %= 86400;
  const hours = Math.floor(seconds / 3600); seconds %= 3600;
  return { days, hours, minutes: Math.floor(seconds / 60), seconds: seconds % 60, hasStartTime: Boolean(match) };
}

export function registrationMomentum(settings) {
  const live = settings.registration_availability;
  const closed = settings.registration_open === false || live?.registration_open === false;
  const capacity = Number(live?.event_capacity);
  const available = live?.available_slots == null ? null : Number(live.available_slots);
  const valid = Number.isInteger(available) && Number.isInteger(capacity) && available >= 0 && capacity > 0 && available <= capacity;
  const earlyBird = !closed && Object.values(live?.categories || {}).some((category) => category.price_type === 'early_bird' && Number(category.available_slots) > 0);
  const quota = Number(settings.early_bird_limit);
  const paid = live?.registered == null ? null : Number(live.registered);
  const earlyBirdRemaining = earlyBird && Number.isInteger(quota) && Number.isInteger(paid) ? Math.max(0, quota - paid) : null;
  return { closed, available: valid ? available : null, capacity: valid ? capacity : null, reservedPercent: valid ? Math.round((capacity - available) / capacity * 100) : null, earlyBird, earlyBirdRemaining };
}
