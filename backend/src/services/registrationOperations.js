const { RACE_CATEGORIES } = require("../constants");

const PAYMENT_HOLD_MINUTES = 30;

function mergeRaceCategories(custom = {}) {
  const merged = { ...RACE_CATEGORIES };
  for (const [name, category] of Object.entries(custom || {})) {
    merged[name] = { ...(RACE_CATEGORIES[name] || {}), ...category };
  }
  return merged;
}

function effectiveEventCapacity(settings = {}) {
  const configured = Number(settings.event_capacity);
  if (Number.isInteger(configured) && configured > 0) return configured;
  const categories = mergeRaceCategories(settings.race_categories);
  return Object.values(categories).reduce(
    (sum, category) => sum + Math.max(0, Number(category.capacity) || 0),
    0,
  );
}

function activeSeatCounts(rows = [], now = new Date()) {
  const cutoff = now.getTime() - PAYMENT_HOLD_MINUTES * 60 * 1000;
  const byCategory = {};
  let paid = 0;
  let pending = 0;
  for (const row of rows) {
    if (row.status === "cancelled") continue;
    const isPaid = row.payment_status === "paid";
    const isHeld =
      row.payment_status === "pending" &&
      new Date(row.created_at).getTime() >= cutoff;
    if (!isPaid && !isHeld) continue;
    const category = row.ride_category || "unknown";
    if (!byCategory[category])
      byCategory[category] = { paid: 0, pending: 0, occupied: 0 };
    if (isPaid) {
      paid += 1;
      byCategory[category].paid += 1;
    } else {
      pending += 1;
      byCategory[category].pending += 1;
    }
    byCategory[category].occupied += 1;
  }
  return { byCategory, paid, pending, occupied: paid + pending };
}

function currentRegistrationPrice({
  now = new Date(),
  eventDate,
  categoryName,
  category,
  earlyBirdEnabled,
  earlyBirdLimit,
  occupiedCount = 0,
}) {
  const selected = category || RACE_CATEGORIES[categoryName];
  if (!selected) return null;
  if (categoryName === "Kid-o-thon")
    return { amount_paise: selected.regular, price_type: "fixed" };
  const eventDay = new Date(`${eventDate || "2026-11-22"}T00:00:00.000+05:30`);
  eventDay.setUTCDate(eventDay.getUTCDate() - 7);
  if (now >= eventDay)
    return { amount_paise: selected.last_week, price_type: "last_week" };
  if (
    earlyBirdEnabled !== false &&
    occupiedCount < Number(earlyBirdLimit ?? 50)
  ) {
    return { amount_paise: selected.early_bird, price_type: "early_bird" };
  }
  return { amount_paise: selected.regular, price_type: "standard" };
}

function buildRegistrationAvailability(
  settings = {},
  counts = {},
  now = new Date(),
) {
  const categories = mergeRaceCategories(settings.race_categories);
  const categoryCounts = counts.byCategory || {};
  const eventCapacity = effectiveEventCapacity(settings);
  const occupied = Number(counts.occupied) || 0;
  const resultCategories = {};
  for (const [name, category] of Object.entries(categories)) {
    const count = categoryCounts[name] || { paid: 0, pending: 0, occupied: 0 };
    const capacity = Math.max(0, Number(category.capacity) || 0);
    const price = currentRegistrationPrice({
      now,
      eventDate: settings.event_date,
      categoryName: name,
      category,
      earlyBirdEnabled: settings.early_bird_enabled,
      earlyBirdLimit: settings.early_bird_limit,
      occupiedCount: Number(counts.paid) || 0,
    });
    const categoryOccupied = Number(count.occupied) || 0;
    const categoryRemaining = Math.max(0, capacity - categoryOccupied);
    const eventRemaining = Math.max(0, eventCapacity - occupied);
    resultCategories[name] = {
      capacity,
      registered: count.paid,
      payment_holds: count.pending,
      occupied: count.occupied,
      available_slots: Math.min(categoryRemaining, eventRemaining),
      utilization_percent:
        capacity > 0
          ? Math.min(100, Math.round((categoryOccupied / capacity) * 100))
          : 0,
      is_full: categoryOccupied >= capacity || occupied >= eventCapacity,
      current_fee_paise: price?.amount_paise ?? null,
      price_type: price?.price_type ?? "unavailable",
    };
  }
  return {
    event_capacity: eventCapacity,
    registered: Number(counts.paid) || 0,
    payment_holds: Number(counts.pending) || 0,
    occupied,
    available_slots: Math.max(0, eventCapacity - occupied),
    utilization_percent:
      eventCapacity > 0
        ? Math.min(100, Math.round((occupied / eventCapacity) * 100))
        : 0,
    is_full: occupied >= eventCapacity,
    registration_open:
      settings.registration_open !== false && occupied < eventCapacity,
    categories: resultCategories,
  };
}

module.exports = {
  PAYMENT_HOLD_MINUTES,
  mergeRaceCategories,
  effectiveEventCapacity,
  activeSeatCounts,
  currentRegistrationPrice,
  buildRegistrationAvailability,
};
