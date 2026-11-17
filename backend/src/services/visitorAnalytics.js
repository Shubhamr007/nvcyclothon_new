const timezoneCountries = require("../data/timezoneCountries.json");
const { ValidationError, ApiError } = require("../errors");
const DAY = 86400000;
const countryNames = new Intl.DisplayNames(["en"], { type: "region" });
const countryCache = new Map();

function parseVisitorRange(query = {}, now = new Date()) {
  const validate = (value) => {
    if (
      typeof value !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      value.startsWith("0000-") ||
      !Number.isFinite(Date.parse(`${value}T00:00:00Z`)) ||
      new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value
    )
      throw new ValidationError("Use valid dates in YYYY-MM-DD format.", "VISITOR_DATE_INVALID");
    return value;
  };
  const to = validate(query.to || now.toISOString().slice(0, 10));
  const from = validate(
    query.from ||
      new Date(Date.parse(`${to}T00:00:00Z`) - 29 * DAY)
        .toISOString()
        .slice(0, 10),
  );
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`) + DAY;
  if (start >= end)
    throw new ValidationError(
      "The start date must be on or before the end date.", "VISITOR_DATE_ORDER",
    );
  if ((end - start) / DAY > 366)
    throw new ValidationError("Select a date range of 366 days or fewer.", "VISITOR_RANGE_TOO_LARGE");
  return {
    from,
    to,
    start: new Date(start).toISOString(),
    end: new Date(end).toISOString(),
    timezone: "UTC",
  };
}

function countryForTimezone(timezone) {
  if (!timezone) return "ZZ";
  if (countryCache.has(timezone)) return countryCache.get(timezone);
  let country = Object.hasOwn(timezoneCountries, timezone) ? timezoneCountries[timezone] : undefined;
  if (!country) {
    try {
      const canonical = new Intl.DateTimeFormat("en", { timeZone: timezone }).resolvedOptions().timeZone;
      country = Object.hasOwn(timezoneCountries, canonical) ? timezoneCountries[canonical] : undefined;
    } catch {
      /* Invalid or unavailable timezone is unmapped. */
    }
  }
  country = country || "ZZ";
  if (countryCache.size < 2048) countryCache.set(timezone, country);
  return country;
}

function countryName(code) {
  return code === "ZZ" ? "Unknown / not mapped" : countryNames.of(code) || code;
}

function buildVisitorAnalytics(rows, range) {
  const validDay = (day) => typeof day === "string"
    && /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= range.from && day <= range.to
    && Number.isFinite(Date.parse(`${day}T00:00:00Z`))
    && new Date(`${day}T00:00:00Z`).toISOString().slice(0,10) === day;
  const validRow = (row) => row && validDay(row.day)
    && row.count != null && Number.isSafeInteger(Number(row.count)) && Number(row.count) >= 0
    && row.hour != null && Number.isInteger(Number(row.hour)) && Number(row.hour) >= 0 && Number(row.hour) <= 23
    && (row.timezone == null || (typeof row.timezone === 'string' && row.timezone.length <= 80));
  if (!Array.isArray(rows) || rows.some((row) => !validRow(row))) {
    throw new ApiError(500, "Visitor analytics data could not be processed.", "VISITOR_DATA_INVALID");
  }
  const hourly = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 }));
  const daily = new Map();
  for (
    let day = Date.parse(range.start);
    day < Date.parse(range.end);
    day += DAY
  )
    daily.set(new Date(day).toISOString().slice(0, 10), 0);
  const timezones = new Map();
  const countries = new Map();
  let total = 0,
    unknown = 0;
  const buckets = rows.map((row) => {
    const count = Number(row.count);
    const hour = Number(row.hour);
    const country = countryForTimezone(row.timezone);
    total += count;
    if (country === "ZZ") unknown += count;
    hourly[hour].count += count;
    daily.set(row.day, (daily.get(row.day) || 0) + count);
    timezones.set(
      row.timezone || "Unknown",
      (timezones.get(row.timezone || "Unknown") || 0) + count,
    );
    countries.set(country, (countries.get(country) || 0) + count);
    return {
      day: row.day,
      hour,
      timezone: row.timezone || null,
      country,
      count,
    };
  });
  return {
    range: { from: range.from, to: range.to, timezone: "UTC" },
    total_visits: total,
    mapped_visits: total - unknown,
    unknown_visits: unknown,
    location_method: "browser_timezone",
    countries: [...countries]
      .map(([country, count]) => ({
        country,
        name: countryName(country),
        count,
      }))
      .sort((a, b) => b.count - a.count),
    hourly,
    daily: [...daily].map(([day, count]) => ({ day, count })),
    half_day: [
      {
        label: "00:00–11:59",
        count: hourly.slice(0, 12).reduce((sum, r) => sum + r.count, 0),
      },
      {
        label: "12:00–23:59",
        count: hourly.slice(12).reduce((sum, r) => sum + r.count, 0),
      },
    ],
    timezones: [...timezones]
      .map(([timezone, count]) => ({ timezone, count }))
      .sort((a, b) => b.count - a.count),
    buckets,
  };
}
module.exports = {
  parseVisitorRange,
  countryForTimezone,
  buildVisitorAnalytics,
};
