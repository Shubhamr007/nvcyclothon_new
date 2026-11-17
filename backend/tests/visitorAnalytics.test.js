const { parseVisitorRange, countryForTimezone, buildVisitorAnalytics } = require('../src/services/visitorAnalytics');
const { MockRepository } = require('../src/db/mockRepository');
const { PostgresRepository } = require('../src/db/postgresRepository');

const query = { from: '2026-11-14', to: '2026-11-16' };
const range = () => parseVisitorRange(query);

describe('Visitor map analytics', () => {
  it('uses inclusive UTC calendar dates and an exclusive next-day database boundary', () => {
    expect(range()).toMatchObject({ start:'2026-11-14T00:00:00.000Z', end:'2026-11-17T00:00:00.000Z', timezone:'UTC' });
    expect(parseVisitorRange({},new Date('2026-11-15T09:00:00Z'))).toMatchObject({ from:'2026-10-17',to:'2026-11-15' });
  });
  it('rejects malformed, impossible, reversed and excessive date ranges', () => {
    for (const input of [{to:'garbage'}, {from:'2026-02-30',to:'2026-03-01'}, {from:'2026-11-17',to:'2026-11-16'}, {from:['2026-11-14'],to:'2026-11-16'}, {from:'2024-01-01',to:'2026-01-01'}]) expect(()=>parseVisitorRange(input)).toThrow();
  });
  it('recognizes browser timezone aliases while leaving UTC and invalid zones unmapped', () => {
    expect(countryForTimezone('Asia/Kolkata')).toBe('IN');
    expect(countryForTimezone('Asia/Calcutta')).toBe('IN');
    expect(countryForTimezone('US/Eastern')).toBe('US');
    expect(countryForTimezone('Europe/London')).toBe('GB');
    for (const zone of ['UTC','Etc/GMT+5',null,'Not/AZone']) expect(countryForTimezone(zone)).toBe('ZZ');
  });
  it('counts grouped visits, includes unmapped traffic, and fills zero-visit dates', () => {
    const result = buildVisitorAnalytics([
      {day:'2026-11-14',hour:5,timezone:'Asia/Calcutta',count:'7'},
      {day:'2026-11-16',hour:20,timezone:'America/New_York',count:3},
      {day:'2026-11-16',hour:20,timezone:null,count:2},
    ],range());
    expect(result.total_visits).toBe(12); expect(result.mapped_visits).toBe(10); expect(result.unknown_visits).toBe(2);
    expect(result.countries.reduce((sum,row)=>sum+row.count,0)).toBe(12);
    expect(result.daily).toEqual([{day:'2026-11-14',count:7},{day:'2026-11-15',count:0},{day:'2026-11-16',count:5}]);
    expect(result.hourly).toHaveLength(24); expect(result.hourly[20].count).toBe(5);
    expect(result.half_day.map((row)=>row.count)).toEqual([7,5]);
  });
  it('filters mock data at both date boundaries without changing stored records', async () => {
    const repo = new MockRepository();
    repo.tables.page_visits = ['2026-11-14T23:59:59Z','2026-11-15T00:00:00Z','2026-11-15T23:59:59Z','2026-11-16T00:00:00Z'].map((created_at)=>({created_at,timezone:'Asia/Kolkata'}));
    const result = await repo.getVisitorAnalytics({from:'2026-11-15',to:'2026-11-15'});
    expect(result.total_visits).toBe(2); expect(repo.tables.page_visits).toHaveLength(4);
  });
  it('uses a single parameterized aggregate query over the existing date index', async () => {
    const repo = Object.create(PostgresRepository.prototype);
    repo.pool = {query:vi.fn().mockResolvedValue({rows:[]})};
    await repo.getVisitorAnalytics(query);
    expect(repo.pool.query).toHaveBeenCalledTimes(1);
    const [sql,params] = repo.pool.query.mock.calls[0];
    expect(sql).toContain('created_at >= $1'); expect(sql).toContain('created_at < $2'); expect(sql).toContain('GROUP BY'); expect(sql).not.toContain('SELECT *');
    expect(params).toEqual([range().start,range().end]);
  });
  it('filters a selected country locally, retaining empty dates and totals', async () => {
    const {visitorScope} = await import('../../client/src/features/admin/analytics/visitorScope.js');
    const data = buildVisitorAnalytics([{day:'2026-11-14',hour:5,timezone:'Asia/Kolkata',count:7},{day:'2026-11-16',hour:20,timezone:null,count:2}],range());
    expect(visitorScope(data,'ALL').total).toBe(9);
    expect(visitorScope(data,'IN').total).toBe(7);
    expect(visitorScope(data,'ZZ').total).toBe(2);
    expect(visitorScope(data,'FR').total).toBe(0);
    expect(visitorScope(data,'IN').daily.map((row)=>row.count)).toEqual([7,0,0]);
  });
});
