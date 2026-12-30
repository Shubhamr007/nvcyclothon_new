function registrationDay(now = new Date()) {
  const day = new Date(now.getTime() + 19800000).toISOString().slice(0, 10);
  const start = new Date(`${day}T00:00:00+05:30`);
  return { day, start, end: new Date(start.getTime() + 86400000) };
}
module.exports = { registrationDay };
