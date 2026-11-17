"use strict";

const fs = require("fs/promises");
const path = require("path");
const crypto = require("crypto");

const inFlight = new Map();

async function getOrCreatePdf({ rootDirectory, directory, filename, generate }) {
  const filePath = path.join(rootDirectory, directory, filename);
  try {
    const cached = await fs.readFile(filePath);
    if (cached.length > 0) {
      return cached;
    }
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw error;
    }
  }

  if (inFlight.has(filePath)) {
    return inFlight.get(filePath);
  }

  const generation = (async () => {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const pdf = await generate();
    const temporaryPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(temporaryPath, pdf);
    await fs.rename(temporaryPath, filePath);
    return pdf;
  })();

  inFlight.set(filePath, generation);
  try {
    return await generation;
  } finally {
    inFlight.delete(filePath);
  }
}

async function documentFingerprint(registration, settings, templatePath, extra = {}) {
  const hash = crypto.createHash('sha256');
  hash.update(JSON.stringify({
    id:registration.id, full_name:registration.full_name, bib_number:registration.bib_number,
    ride_category:registration.ride_category, email:registration.email, phone:registration.phone,
    t_shirt_size:registration.t_shirt_size, event_date:settings.event_date,
    event_location:settings.event_location, event_start_time:settings.event_start_time, ...extra,
  }));
  if (templatePath) {
    try { hash.update(await fs.readFile(templatePath)); }
    catch (error) { if (error.code !== 'ENOENT') throw error; hash.update('template-missing'); }
  }
  return hash.digest('hex').slice(0,24);
}

module.exports = {
  documentFingerprint,
  getOrCreatePdf,
};
