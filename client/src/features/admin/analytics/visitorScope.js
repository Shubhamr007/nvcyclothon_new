export function defaultVisitorDates(now = new Date()) {
  return { from: new Date(now.getTime()-29*86400000).toISOString().slice(0,10), to: now.toISOString().slice(0,10) };
}
export function visitorScope(data, country = 'ALL') {
  const rows = (data?.buckets || []).filter((row) => country === 'ALL' || row.country === country);
  const daily = new Map((data?.daily || []).map((row) => [row.day,0]));
  const hourly = Array.from({length:24},(_,hour) => ({hour,count:0}));
  const timezones = new Map();
  let total = 0;
  for (const row of rows) {
    const count = Number(row.count); total += count;
    hourly[row.hour].count += count;
    daily.set(row.day,(daily.get(row.day)||0)+count);
    const zone = row.timezone || 'Unknown'; timezones.set(zone,(timezones.get(zone)||0)+count);
  }
  return { total, daily:[...daily].map(([day,count])=>({day,count})),hourly,timezones:[...timezones].map(([timezone,count])=>({timezone,count})).sort((a,b)=>b.count-a.count) };
}

export function validateVisitorSnapshot(data) {
  const count = (value) => Number.isSafeInteger(value) && value >= 0;
  const country = (value) => typeof value === 'string' && /^[A-Z]{2}$/.test(value);
  const day = (value) => typeof value === 'string'
    && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(`${value}T00:00:00Z`))
    && new Date(`${value}T00:00:00Z`).toISOString().slice(0,10) === value;
  const invalid = () => {
    const error = new Error('Visitor analytics response did not match the expected data format.');
    error.code = 'VISITOR_RESPONSE_INVALID';
    throw error;
  };
  if (!data || !day(data.range?.from) || !day(data.range?.to)
    || data.range.from > data.range.to || !count(data.total_visits)
    || !count(data.unknown_visits) || data.unknown_visits > data.total_visits
    || !Array.isArray(data.countries) || !Array.isArray(data.buckets) || !Array.isArray(data.daily)) invalid();

  const inRange = (value) => day(value) && value >= data.range.from && value <= data.range.to;
  const validBucket = (row) => row && inRange(row.day) && count(row.count)
    && Number.isInteger(row.hour) && row.hour >= 0 && row.hour <= 23
    && country(row.country) && (row.timezone == null || typeof row.timezone === 'string');
  if (data.countries.some((row) => !row || !country(row.country) || typeof row.name !== 'string' || !count(row.count))
    || data.buckets.some((row) => !validBucket(row))
    || data.daily.some((row) => !row || !inRange(row.day) || !count(row.count))) invalid();

  const expectedDays = (Date.parse(data.range.to)-Date.parse(data.range.from))/86400000 + 1;
  const total = (rows) => rows.reduce((sum,row) => sum + row.count,0);
  if (expectedDays > 366 || data.daily.length !== expectedDays
    || new Set(data.daily.map((row) => row.day)).size !== expectedDays
    || new Set(data.countries.map((row) => row.country)).size !== data.countries.length
    || total(data.daily) !== data.total_visits || total(data.buckets) !== data.total_visits
    || total(data.countries) !== data.total_visits) invalid();
  return data;
}
