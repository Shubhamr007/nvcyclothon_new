const { formatBib, parseBibIds, planBibAssignments } = require('../src/services/bibNumbers');
const { MockRepository } = require('../src/db/mockRepository');
const { PostgresRepository } = require('../src/db/postgresRepository');
const { generateBibPdf } = require('../src/services/bibPdf');
const { PDFDocument } = require('pdf-lib');

const row = (id, category = '10 Km Green Ride', extra = {}) => ({ id, ride_category: category, full_name: `Rider ${id}`, payment_status: 'paid', status: 'approved', ...extra });
const repoWith = (rows) => {
  const repo = new MockRepository();
  repo.tables.cyclothon_registrations = rows;
  return repo;
};

describe('Category bib numbers', () => {
  it.each([
    ['10 Km Green Ride', '1001', '1002'], ['30 Km MTB Challenge', '3001', '3002'],
    ['60 Km Road Challenge', '6001', '6002'], ['Kid-o-thon', 'K001', 'K002'],
  ])('assigns the requested format for %s', (category, first, second) => {
    expect(formatBib(category, 1)).toBe(first);
    expect(formatBib(category, 2)).toBe(second);
  });

  it('sorts by registration ID and maintains independent category sequences', async () => {
    const repo = repoWith([row(3), row(2, 'Kid-o-thon'), row(1), row(4, '30 Km MTB Challenge')]);
    const result = await repo.assignBibNumbers([3, 2, 1, 4]);
    expect(result.items.map((r) => r.bib_number)).toEqual(['1001', 'K001', '1002', '3001']);
    expect(result.generated).toBe(4);
    const repeat = await repo.assignBibNumbers([1, 2, 3, 4]);
    expect(repeat.generated).toBe(0);
    expect(repeat.existing).toBe(4);
  });

  it('retains the high-water mark after a participant is deleted', async () => {
    const repo = repoWith([row(1)]);
    await repo.assignBibNumbers([1]);
    repo.tables.cyclothon_registrations = [row(2)];
    expect((await repo.assignBibNumbers([2])).items[0].bib_number).toBe('1002');
  });

  it('preserves existing bibs and skips unpaid and cancelled registrations', async () => {
    const repo = repoWith([row(1, undefined, { bib_number: '1042' }), row(2, undefined, { payment_status: 'pending' }), row(3, undefined, { status: 'cancelled' }), row(4)]);
    const result = await repo.assignBibNumbers([1, 2, 3, 4, 99]);
    expect(result.items.map((r) => r.bib_number)).toEqual(['1042', '1043']);
    expect(result.skipped).toHaveLength(2);
    expect(result.missing_ids).toEqual([99]);
  });

  it('rolls back the entire batch on range exhaustion or unknown categories', async () => {
    const repo = repoWith([row(1), row(2)]);
    repo.tables.bib_number_counters = { '10 Km Green Ride': 998 };
    await expect(repo.assignBibNumbers([1, 2])).rejects.toThrow('range is full');
    expect(repo.tables.cyclothon_registrations.every((r) => !r.bib_number)).toBe(true);
    expect(() => planBibAssignments([row(1, 'Unknown')], [1])).toThrow('not configured');
    expect(() => formatBib('Kid-o-thon', 1000)).toThrow('range is full');
  });

  it('does not duplicate numbers across concurrent repeated assignments', async () => {
    const repo = repoWith([row(1), row(2), row(3)]);
    await Promise.all([repo.assignBibNumbers([1, 2]), repo.assignBibNumbers([2, 3])]);
    expect(repo.tables.cyclothon_registrations.map((r) => r.bib_number)).toEqual(['1001', '1002', '1003']);
  });

  it('uses a database transaction lock and bound parameters for PostgreSQL allocation', async () => {
    const repo = Object.create(PostgresRepository.prototype);
    const client = { query: vi.fn(async (sql) => {
      if (sql.includes('ORDER BY id FOR UPDATE')) return { rows: [row(1, 'Kid-o-thon')] };
      return { rows: [] };
    }) };
    repo.withTransaction = async (work) => work(client);
    const result = await repo.assignBibNumbers([1]);
    expect(result.items[0].bib_number).toBe('K001');
    expect(client.query.mock.calls[0][0]).toContain('pg_advisory_xact_lock');
    expect(client.query.mock.calls.find(([sql]) => sql.includes('FROM unnest'))[1]).toEqual([[1], ['K001']]);
  });

  it('validates IDs without accepting partial integers or unbounded batches', () => {
    expect(parseBibIds({ registration_ids: [3, 1, 3] })).toEqual([1, 3]);
    for (const ids of [[], ['1'], [1.5], [0], Array(1001).fill(1)]) expect(() => parseBibIds({ registration_ids: ids })).toThrow();
  });

  it('finds numeric and kids bibs in the volunteer search', async () => {
    const repo = repoWith([row(1, 'Kid-o-thon', { bib_number: 'K001' }), row(1001), row(2, undefined, { bib_number: '1001' })]);
    expect((await repo.searchRegistrationsForCheckin('k001'))[0].id).toBe(1);
    expect((await repo.searchRegistrationsForCheckin('1001'))[0].id).toBe(2);
    expect((await repo.searchRegistrationsForCheckin('#1001'))[0].id).toBe(1001);
  });

  it('creates a valid A5 landscape PDF for each bib and requires an entry token', async () => {
    const rows = [row(1, 'Kid-o-thon', { bib_number: 'K001', checkin_token: 'secure-token-1' }), row(2, undefined, { bib_number: '1001', checkin_token: 'secure-token-2' })];
    const bytes = await generateBibPdf(rows, { eventDate: '2026-11-22' });
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(2);
    expect(pdf.getPages()[0].getSize().width).toBeCloseTo(595.28);
    await expect(generateBibPdf([row(1)])).rejects.toThrow('Generate bib numbers');
  });
});
