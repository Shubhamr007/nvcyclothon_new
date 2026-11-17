const { ValidationError, ConflictError } = require('../errors');

const BIB_CATEGORIES = Object.freeze({
  '10 Km Green Ride': '1',
  '30 Km MTB Challenge': '3',
  '60 Km Road Challenge': '6',
  'Kid-o-thon': 'K',
});

function formatBib(category, sequence) {
  const prefix = BIB_CATEGORIES[category];
  if (!prefix) throw new ValidationError(`Bib numbering is not configured for ${category}`);
  if (!Number.isInteger(sequence) || sequence < 1 || sequence > 999) {
    throw new ConflictError(`The ${category} bib range is full (999 bibs). Existing bibs have not been changed.`);
  }
  return `${prefix}${String(sequence).padStart(3, '0')}`;
}

function parseBibIds(body) {
  const ids = body?.registration_ids;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 1000 ||
      ids.some((id) => !Number.isInteger(id) || id <= 0 || id > 2147483647)) {
    throw new ValidationError('Select between 1 and 1,000 valid participant IDs');
  }
  return [...new Set(ids)].sort((a, b) => a - b);
}

/** Plan first, mutate second: overflow or unsupported categories cannot partially assign a batch. */
function planBibAssignments(registrations, ids, counters = {}, issued = []) {
  const next = { ...counters };
  for (const row of issued) {
    const prefix = BIB_CATEGORIES[row.ride_category];
    if (prefix && new RegExp(`^${prefix}\\d{3}$`).test(row.bib_number || '')) {
      next[row.ride_category] = Math.max(Number(next[row.ride_category] || 0), Number(row.bib_number.slice(1)));
    }
  }
  const items = [], updates = [], skipped = [];
  for (const row of [...registrations].sort((a, b) => a.id - b.id)) {
    if (row.payment_status !== 'paid' || row.status === 'cancelled') {
      skipped.push({ id: row.id, reason: row.status === 'cancelled' ? 'cancelled' : 'payment_pending' });
      continue;
    }
    if (row.bib_number) {
      const prefix = BIB_CATEGORIES[row.ride_category];
      if (!prefix || !new RegExp(`^${prefix}\\d{3}$`).test(row.bib_number) || row.bib_number.endsWith('000')) {
        throw new ConflictError(`Participant #${row.id} has a bib that does not match their category. Review it before generating bibs.`);
      }
      items.push({ id: row.id, bib_number: row.bib_number, ride_category: row.ride_category });
      continue;
    }
    const sequence = Number(next[row.ride_category] || 0) + 1;
    const bib = formatBib(row.ride_category, sequence);
    next[row.ride_category] = sequence;
    const item = { id: row.id, bib_number: bib, ride_category: row.ride_category };
    items.push(item); updates.push(item);
  }
  const found = new Set(registrations.map((r) => r.id));
  return { items, updates, counters: next, generated: updates.length, existing: items.length - updates.length,
    skipped, missing_ids: ids.filter((id) => !found.has(id)) };
}
module.exports = { BIB_CATEGORIES, formatBib, parseBibIds, planBibAssignments };
