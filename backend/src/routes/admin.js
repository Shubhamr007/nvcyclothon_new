const {hasPermission} = require("../services/adminPermissions");
const adminAccounts = require("../services/adminAccounts");
const { escapeCsvCell } = require("../services/spreadsheet");
const fs = require("fs");
const path = require("path");
const bcrypt = require("bcryptjs");
const express = require("express");
const multer = require("multer");
const { parse: parseCsv } = require("csv-parse/sync");
const ExcelJS = require("exceljs");
const pdfParse = require("pdf-parse");
const { generateParticipationCertificate, generateRiderPassPdf, generateVolunteerCertificatePdf, riderId } = require("../services/eventDocuments");
const { parseBibIds } = require("../services/bibNumbers");
const { generateBibPdf } = require("../services/bibPdf");
const { generateFinanceAuditWorkbook } = require("../services/financeExcelExport");
const {
  ValidationError,
  NotFoundError,
  ConflictError,
  UnsupportedMediaTypeError,
  TooLargeError,
} = require("../errors");
const {
  parseSchema,
  bulkStatusUpdateSchema,
  bulkBatchSchema,
  statusUpdateSchema,
  guardianConsentUpdateSchema,
  offerSchema,
  chiefGuestSchema,
  galleryItemSchema,
  organizingMemberSchema,
  sponsorshipTierSchema,
  delegationSchema,
  eventUpdateEmailSchema,
  siteSettingsPatchSchema,
  communityModerationSchema,
  volunteerAccountCreateSchema,
  volunteerAccountUpdateSchema,
  financeBudgetSchema,
  registrationOperationsSchema,
  normalizeOfferInput,
  normalizeGuardianConsentInput,
  normalizeChiefGuestInput,
  normalizeGalleryItemInput,
  normalizeOrganizingMemberInput,
  normalizeDelegationInput,
  partnerVendorReviewSchema,
  partnerApplicationSchema,
  vendorApplicationSchema,
  normalizePartnerApplicationInput,
  normalizeVendorApplicationInput,
} = require("../services/validation");
const { deleteCommunityImage } = require("../services/communityMedia");
const { getOrCreatePdf } = require("../services/documentStorage");
const { storeProfileImage } = require("../services/profileMedia");
const { createPartnerVendorMediaService } = require("../services/partnerVendorMedia");
const { sendRegistrationFollowupLink, needsRegistrationFollowup } = require("../services/registrationFollowup");
const { adminEvents } = require("../services/adminEvents");

const EMAIL_REGEX = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

function parsePositiveInt(value, fieldName) {
  const parsed = Number.parseInt(String(value), 10);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new ValidationError(`Invalid ${fieldName}`);
  }
  return parsed;
}

function validateCompletedFinanceSetup(budget) {
  const plan = budget.budget_plan || {};
  if (!Number.isInteger(plan.expected_riders) || plan.expected_riders <= 0) {
    throw new ValidationError("Enter an expected paid rider count above zero before completing finance setup");
  }
  if (!Number.isFinite(plan.average_ticket) || plan.average_ticket <= 0) {
    throw new ValidationError("Enter a planned average ticket fee above zero before completing finance setup");
  }
  const items = (budget.expense_categories || []).flatMap((category) => category.items || []);
  if (items.length === 0) {
    throw new ValidationError("Add at least one expense budget line before completing finance setup");
  }
  if (!items.some((item) => item.isVariable)) {
    throw new ValidationError("Add at least one per-rider expense before completing finance setup");
  }
  let variableCostPerRider = 0;
  for (const item of items) {
    if (item.isVariable) {
      const unitCost = Number(item.unitCost ?? item.variablePerRider);
      if (!Number.isFinite(unitCost) || unitCost < 0) {
        throw new ValidationError(`Enter a valid per-rider cost for ${item.label}`);
      }
      variableCostPerRider += unitCost;
    }
  }
  if (plan.average_ticket <= variableCostPerRider) {
    throw new ValidationError("The planned average ticket fee must exceed the total variable cost per rider");
  }
}

const DOCUMENT_VERSION = "2026-approved-v2";

async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let nextIndex = 0;
  async function consume() {
    while (true) {
      const index = nextIndex++;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => consume())
  );
  return results;
}

async function getCachedRiderPass(config, repository, registration, checkinPayload, settings = null) {
  const assigned = await repository.assignBibNumbers([registration.id]);
  registration.bib_number = assigned.items.find((item) => item.id === registration.id)?.bib_number;
  if (!registration.bib_number) throw new ConflictError('Only paid, active participants are eligible for bibs');
  const siteSettings = settings || (await repository.getSiteSettings());
  return getOrCreatePdf({
    rootDirectory: config.uploadDir,
    directory: "generated-documents",
    filename: `rider-pass-${DOCUMENT_VERSION}-${registration.id}-${registration.bib_number}.pdf`,
    generate: () => generateRiderPassPdf({
      templatePath: config.riderPassTemplatePath,
      registration,
      checkinPayload,
      eventDate: siteSettings.event_date,
      assemblyPoint: siteSettings.event_location,
    }),
  });
}

async function getCachedCertificate(config, repository, registration, settings = null) {
  const siteSettings = settings || (await repository.getSiteSettings());
  return getOrCreatePdf({
    rootDirectory: config.uploadDir,
    directory: "generated-documents",
    filename: `certificate-${DOCUMENT_VERSION}-${registration.id}.pdf`,
    generate: () => generateParticipationCertificate({
      templatePath: config.certificateTemplatePath,
      registration,
      eventDate: siteSettings.event_date,
      venue: siteSettings.event_location,
    }),
  });
}

function toVolunteerAccountRead(account) {
  return {
    id: account.id,
    volunteer_id: account.volunteer_id,
    display_name: account.display_name,
    email: account.email || null,
    phone: account.phone || null,
    role: account.role || "Check-in Desk",
    organization: account.organization || null,
    certificate_status: account.certificate_status || "not_issued",
    certificate_sent_at: account.certificate_sent_at || null,
    credentials_sent_at: account.credentials_sent_at || null,
    active: account.active,
    created_at: account.created_at,
    updated_at: account.updated_at,
  };
}

function generateVolunteerId(name, existingIds) {
  const base = String(name || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 10);
  const prefix = base.length >= 2 ? `vol-${base}` : "vol";
  let candidate = prefix;
  let counter = 1;
  while (existingIds.has(candidate)) {
    counter += 1;
    candidate = `${prefix}-${counter}`;
  }
  return candidate;
}

const FRIENDLY_WORDS = ["Rewa", "Cyclo", "Ride", "Sprint", "Pedal", "Champion", "Hero", "Velox"];
function generateFriendlyPassword() {
  const word = FRIENDLY_WORDS[Math.floor(Math.random() * FRIENDLY_WORDS.length)];
  const num = Math.floor(100 + Math.random() * 900);
  return `${word}@${num}`;
}

function runMulter(upload, req, res) {
  return new Promise((resolve, reject) => {
    upload(req, res, (error) => {
      if (!error) {
        resolve();
        return;
      }
      if (error.code === "LIMIT_FILE_SIZE") {
        reject(new TooLargeError("The uploaded file exceeds the upload limit"));
        return;
      }
      reject(error);
    });
  });
}

function normalizeRosterRow(row) {
  const normalized = {};
  for (const [key, value] of Object.entries(row || {})) {
    const normalizedKey = String(key || "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, "_");
    normalized[normalizedKey] = value;
  }
  return normalized;
}

function normalizeWorksheetCell(value) {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === "object") {
    if (Object.prototype.hasOwnProperty.call(value, "result")) {
      return value.result ?? null;
    }
    if (Object.prototype.hasOwnProperty.call(value, "text")) {
      return value.text ?? null;
    }
    if (Array.isArray(value.richText)) {
      return value.richText.map((item) => item.text || "").join("") || null;
    }
    if (value.hyperlink) {
      return value.text || value.hyperlink;
    }
  }
  return value;
}

function parseCsvRows(content) {
  const records = parseCsv(content, {
    bom: true,
    columns: true,
    skip_empty_lines: true,
    relax_column_count: true,
    trim: true,
  });
  return records.map((row) => {
    const normalized = {};
    for (const [key, value] of Object.entries(row || {})) {
      normalized[key] = value === "" ? null : value;
    }
    return normalized;
  });
}

async function parseXlsxRows(content) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(content);
  const worksheet = workbook.worksheets[0];
  if (!worksheet) {
    return [];
  }

  const headerRow = worksheet.getRow(1);
  const headers = [];
  for (let column = 1; column <= headerRow.cellCount; column += 1) {
    const value = normalizeWorksheetCell(headerRow.getCell(column).value);
    headers.push(String(value || "").trim());
  }
  if (!headers.some(Boolean)) {
    return [];
  }

  const rows = [];
  for (let rowIndex = 2; rowIndex <= worksheet.rowCount; rowIndex += 1) {
    const row = worksheet.getRow(rowIndex);
    const mapped = {};
    let hasValue = false;
    for (let column = 1; column <= headers.length; column += 1) {
      const key = headers[column - 1];
      if (!key) {
        continue;
      }
      const value = normalizeWorksheetCell(row.getCell(column).value);
      mapped[key] = value === "" ? null : value;
      if (value !== null && value !== undefined && value !== "") {
        hasValue = true;
      }
    }
    if (hasValue) {
      rows.push(mapped);
    }
  }
  return rows;
}

async function parseRosterRows(file) {
  const filename = String(file.originalname || "").toLowerCase();
  const content = file.buffer;

  if (filename.endsWith(".csv") || filename.endsWith(".xlsx")) {
    try {
      if (filename.endsWith(".csv")) {
        return parseCsvRows(content);
      }
      return await parseXlsxRows(content);
    } catch {
      if (filename.endsWith(".csv")) {
        throw new UnsupportedMediaTypeError("CSV roster must use UTF-8 encoding");
      }
      throw new UnsupportedMediaTypeError("Unable to read this roster spreadsheet");
    }
  }

  if (filename.endsWith(".pdf")) {
    if (!content.slice(0, 5).equals(Buffer.from("%PDF-"))) {
      throw new UnsupportedMediaTypeError("Invalid PDF roster");
    }
    return [{ __pdf__: true, __content__: content }];
  }

  throw new UnsupportedMediaTypeError(
    "Upload a CSV, XLSX, or text-based PDF participant roster"
  );
}

function createCrudHandlers({
  list,
  create,
  update,
  remove,
  parseCreate,
  parseUpdate,
}) {
  return {
    list: async (_req, res) => {
      const items = await list();
      res.json(items);
    },
    create: async (req, res) => {
      const payload = parseCreate(req.body);
      const item = await create(payload);
      res.status(201).json(item);
    },
    update: async (req, res) => {
      const itemId = parsePositiveInt(req.params.itemId, "record id");
      const payload = parseUpdate(req.body);
      const item = await update(itemId, payload);
      if (!item) {
        throw new NotFoundError("Record not found");
      }
      res.json(item);
    },
    remove: async (req, res) => {
      const itemId = parsePositiveInt(req.params.itemId, "record id");
      const deleted = await remove(itemId);
      if (!deleted) {
        throw new NotFoundError("Record not found");
      }
      res.status(204).send();
    },
  };
}

function createAdminRouter({ config, repository, emailService, jobQueue, logger = console, rateLimiter }) {
  const router = express.Router();
  router.get('/me', (req,res) => res.json({user:{id:req.adminSession.user_id,username:req.adminSession.subject,role:req.adminSession.role,permissions:req.adminSession.permissions}}));
  router.use('/accounts',async(req,_res,next)=>{if(!['GET','HEAD'].includes(req.method))await rateLimiter.checkAsync({scope:'admin-accounts',key:req.adminSession.subject,maximum:30,seconds:60,message:'Too many account changes. Wait a minute and retry.'});next();});
  router.post('/me/password',async(req,res)=>{
    await rateLimiter.checkAsync({scope:'admin-own-password',key:req.adminSession.subject,maximum:5,seconds:60,message:'Too many password change attempts. Wait a minute and retry.'});
    await adminAccounts.changeOwnPassword(repository,req.adminSession.subject,req.body);
    res.json({changed:true});
    adminEvents.publish({type:'accounts',action:'sessions_revoked',id:req.adminSession.subject});
  });
  router.get('/accounts', async (_req,res)=>res.json({items:await adminAccounts.listAccounts(repository),roles:['owner','finance','operations','content','viewer']}));
  router.post('/accounts', async (req,res)=>res.status(201).json(await adminAccounts.createAccount(repository,req.body)));
  router.patch('/accounts/:username', async (req,res)=>{const result=await adminAccounts.updateAccount(repository,req.params.username,req.body,req.adminSession.subject);adminEvents.publish({type:'accounts',action:'access_changed',id:req.params.username});res.json(result);});
  router.post('/accounts/:username/revoke-sessions', async (req,res)=>{const result=await adminAccounts.revokeSessions(repository,req.params.username);adminEvents.publish({type:'accounts',action:'sessions_revoked',id:req.params.username});res.json(result);});
  router.get('/audit-log', async (req,res)=>res.json(await adminAccounts.listAudit(repository,req.query)));
  router.use(async(req,_res,next)=>{
    if(['GET','HEAD'].includes(req.method) && /\/(export|export-excel|template)(?:\/|$)/.test(req.path))await adminAccounts.recordExportRequest(repository,req);
    next();
  });

  router.post("/client-errors", async (req,res) => {
    await rateLimiter?.checkAsync({ scope:"client-diagnostics", key:"admin-clients", maximum:60, seconds:60, message:"Too many diagnostic reports. Please try again later." });
    const { safeId, writeDiagnostic } = require("../services/diagnosticLog");
    const body = req.body || {};
    if (!safeId(body.incident_id) || !safeId(body.module) || !safeId(body.code)) throw new ValidationError("Invalid diagnostic report.");
    const frames = Array.isArray(body.stack_frames) ? body.stack_frames.slice(0,8).filter((frame)=>/^[a-zA-Z0-9_.-]{1,120}$/.test(frame?.file || '') && Number.isInteger(frame.line) && frame.line >= 0 && frame.line < 100000000 && Number.isInteger(frame.column) && frame.column >= 0 && frame.column < 100000000).map(({file,line,column})=>({file,line,column})) : [];
    writeDiagnostic(logger,"error","client.error",{
      request_id:req.id, incident_id:body.incident_id, module:body.module, code:body.code,
      related_request_id:safeId(body.request_id) || undefined,
      error_name:safeId(body.error_name) || 'Error', release:safeId(body.release) || 'unversioned', stack_frames:frames,
    });
    res.status(202).json({accepted:true,request_id:req.id});
  });

  router.post("/bulk-delete", async (req, res) => {
    const entity = String(req.body?.entity || "");
    const rawIds = req.body?.ids;
    if (!Array.isArray(rawIds) || rawIds.length === 0 || rawIds.length > 500) {
      throw new ValidationError("Select between 1 and 500 records to delete");
    }
    const ids = [...new Set(rawIds.map((id) => parsePositiveInt(id, "record id")))];
    const result = await repository.deleteAdminRecords(entity, ids);

    for (const key of result.mediaKeys || []) {
      if (!key || key.startsWith("http")) continue;
      if (entity === "community") {
        deleteCommunityImage(config, key);
        continue;
      }
      const media = createPartnerVendorMediaService(config);
      const filePath = path.resolve(media.getFilePath(key));
      const uploadRoot = path.resolve(config.uploadDir) + path.sep;
      if (filePath.startsWith(uploadRoot) && fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }

    res.json({
      deleted: result.deleted.length,
      deleted_ids: result.deleted,
      skipped: result.skipped.length,
      skipped_ids: result.skipped,
      message: result.skipped.length
        ? "Some selected records were retained because they are paid, approved, reviewed, or otherwise protected."
        : "Selected records deleted.",
    });
  });

  async function recordDelivery(registration, emailType, subject, sent) {
    await repository.recordEmailDelivery({
      registrationId: registration.id,
      emailType,
      recipient: registration.email,
      subject,
      sent,
      status: config.emailEnabled ? (sent ? "sent" : "failed") : "disabled",
    });
  }

  const rosterUpload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: config.maxUploadSizeBytes,
      files: 1,
    },
  }).single("roster_file");

  const certificateUpload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: config.maxUploadSizeBytes,
      files: 1,
    },
  }).single("certificate_file");

  router.get("/analytics", async (_req, res) => {
    const analytics = await repository.getAnalytics();
    const pvAnalytics = await repository.getPartnerVendorAnalytics();
    res.json({ ...analytics, ...pvAnalytics });
  });
  router.get("/visitor-analytics", async (req, res) => {
    res.json(await repository.getVisitorAnalytics({ from: req.query.from, to: req.query.to }));
  });

  router.get("/finance/summary", async (_req, res) => {
    const summary = await repository.getFinanceSummary();
    res.json(summary);
  });

  router.get("/finance/registration-operations", async (_req, res) => {
    res.json(await repository.getRegistrationOperations());
  });

  router.put("/finance/registration-operations", async (req, res) => {
    const payload = parseSchema(registrationOperationsSchema, req.body || {});
    res.json(await repository.updateRegistrationOperations(payload));
  });

  router.put("/finance/budget", async (req, res) => {
    const payload = parseSchema(financeBudgetSchema, req.body || {});
    const { expected_updated_at: expectedUpdatedAt, ...budget } = payload;
    if (budget.budget_plan?.setup_complete === true) {
      validateCompletedFinanceSetup(budget);
    }
    const updated = await repository.updateEventBudget(budget, expectedUpdatedAt || null);
    res.json(updated);
  });

  router.get("/finance/export-excel", async (_req, res) => {
    const summary = await repository.getFinanceSummary();
    const workbook = await generateFinanceAuditWorkbook(summary);
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="NV_Cyclothon_2026_Finance_Summary.xlsx"'
    );
    await workbook.xlsx.write(res);
    res.end();
  });

  router.post("/profile-images", async (req, res) => {
    const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } }).single("image");
    await runMulter(upload, req, res);
    res.status(201).json({ image_url: await storeProfileImage(config, req.file) });
  });

  function settingsForAccount(settings,session) {
    if (hasPermission(session,'finance.read')) return settings;
    const {event_budget, ...publicConfiguration} = settings;
    return publicConfiguration;
  }
  router.get("/settings", async (req, res) => {
    const settings = await repository.getSiteSettings();
    res.json(settingsForAccount(settings,req.adminSession));
  });

  router.patch("/settings", async (req, res) => {
    const patch = parseSchema(siteSettingsPatchSchema, req.body || {});
    const { expected_updated_at: expectedUpdatedAt, ...changes } = patch;
    const settings = await repository.updateSiteSettings(changes, expectedUpdatedAt);
    res.json(settingsForAccount(settings,req.adminSession));
  });

  router.get("/volunteers", async (_req, res) => {
    const accounts = await repository.listVolunteerAccounts();
    res.json(accounts.map(toVolunteerAccountRead));
  });

  router.get("/volunteers/template", async (_req, res) => {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "NV Cyclothon 2026";
    const sheet = workbook.addWorksheet("Volunteers", {
      views: [{ showGridLines: true }],
    });

    sheet.columns = [
      { header: "Full Name *", key: "full_name", width: 26 },
      { header: "Email *", key: "email", width: 28 },
      { header: "Phone", key: "phone", width: 18 },
      { header: "Assigned Role", key: "role", width: 22 },
      { header: "College / Organization", key: "organization", width: 28 },
      { header: "Custom Volunteer ID (Optional)", key: "volunteer_id", width: 25 },
      { header: "Custom Password (Optional)", key: "password", width: 25 },
    ];

    const headerRow = sheet.getRow(1);
    headerRow.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
    headerRow.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF071313" },
    };
    headerRow.alignment = { vertical: "middle", horizontal: "center" };
    headerRow.height = 28;

    sheet.addRow({
      full_name: "Aarav Sharma",
      email: "aarav.sharma@example.com",
      phone: "9876543210",
      role: "Check-in Desk",
      organization: "Rewa Engineering College",
      volunteer_id: "",
      password: "",
    });
    sheet.addRow({
      full_name: "Priya Patel",
      email: "priya.patel@example.com",
      phone: "9876543211",
      role: "Bib Distribution",
      organization: "TRS College Rewa",
      volunteer_id: "",
      password: "",
    });
    sheet.addRow({
      full_name: "Vikram Singh",
      email: "vikram.singh@example.com",
      phone: "9876543212",
      role: "Route Marshal",
      organization: "Rewa Cycling Club",
      volunteer_id: "",
      password: "",
    });

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      "attachment; filename=\"nv-cyclothon-volunteer-template.xlsx\""
    );
    await workbook.xlsx.write(res);
    res.end();
  });

  router.post("/volunteers", async (req, res) => {
    const payload = parseSchema(volunteerAccountCreateSchema, req.body || {});
    const existing = await repository.listVolunteerAccounts();
    const existingIds = new Set(existing.map((a) => String(a.volunteer_id).toLowerCase()));

    const volunteerId = payload.volunteer_id && String(payload.volunteer_id).trim()
      ? String(payload.volunteer_id).trim().toLowerCase()
      : generateVolunteerId(payload.display_name, existingIds);

    const plainPassword = payload.password && String(payload.password).trim().length >= 6
      ? String(payload.password).trim()
      : generateFriendlyPassword();

    const account = await repository.createVolunteerAccount({
      volunteer_id: volunteerId,
      display_name: payload.display_name,
      email: payload.email || null,
      phone: payload.phone || null,
      role: payload.role || "Check-in Desk",
      organization: payload.organization || null,
      password_hash: await bcrypt.hash(plainPassword, 10),
    });

    let emailSent = false;
    if (payload.send_email !== false && payload.email) {
      const emailPromise = emailService
        .sendVolunteerCredentials({
          recipient: payload.email,
          name: payload.display_name,
          volunteerId,
          password: plainPassword,
          role: payload.role || "Check-in Desk",
        })
        .then(async (sent) => {
          if (sent) {
            await repository.updateVolunteerAccount(account.id, {
              credentials_sent_at: new Date().toISOString(),
            }).catch(() => {});
          }
          return sent;
        })
        .catch(() => false);

      // Wait up to 2.5 seconds for fast SMTP delivery; if longer, return response immediately while email continues in background
      emailSent = await Promise.race([
        emailPromise,
        new Promise((resolve) => setTimeout(() => resolve(false), 2500)),
      ]);
    }

    const responseData = toVolunteerAccountRead(account);
    responseData.generated_password = plainPassword;
    responseData.email_sent = emailSent;
    res.status(201).json(responseData);
  });

  const volunteerUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 },
  }).single("file");

  router.post("/volunteers/bulk-upload", async (req, res) => {
    await runMulter(volunteerUpload, req, res);

    let rows = [];
    if (req.file) {
      const ext = path.extname(req.file.originalname || "").toLowerCase();
      if (ext === ".csv") {
        rows = parseCsv(req.file.buffer, {
          columns: true,
          skip_empty_lines: true,
          trim: true,
        });
      } else {
        rows = await parseXlsxRows(req.file.buffer);
      }
    } else if (Array.isArray(req.body)) {
      rows = req.body;
    } else if (Array.isArray(req.body?.volunteers)) {
      rows = req.body.volunteers;
    } else {
      throw new ValidationError("Upload an Excel/CSV file or pass volunteers array");
    }

    if (!rows.length) {
      throw new ValidationError("No data rows found in the uploaded file");
    }

    const sendEmailOption = req.query.send_email !== "false" && req.body?.send_email !== false;
    const existing = await repository.listVolunteerAccounts();
    const existingIds = new Set(existing.map((a) => String(a.volunteer_id).toLowerCase()));

    const imported = [];
    const skipped = [];

    for (const rawRow of rows) {
      const row = {};
      for (const [k, v] of Object.entries(rawRow || {})) {
        row[String(k).trim().toLowerCase().replace(/[^a-z0-9]/g, "")] = v;
      }

      const name = String(row.fullname || row.name || row.displayname || "").trim();
      const email = String(row.email || row.emailaddress || "").trim().toLowerCase();
      const phone = String(row.phone || row.mobile || row.contact || "").trim();
      const role = String(row.assignedrole || row.role || row.station || "Check-in Desk").trim();
      const organization = String(row.collegeorganization || row.college || row.organization || "").trim();
      let customId = String(row.customvolunteerid || row.volunteerid || row.id || "").trim().toLowerCase();
      let customPass = String(row.custompassword || row.password || "").trim();

      if (!name) {
        skipped.push({ row: rawRow, reason: "Missing volunteer name" });
        continue;
      }

      const volunteerId = customId && /^[a-zA-Z0-9._-]+$/.test(customId) && !existingIds.has(customId)
        ? customId
        : generateVolunteerId(name, existingIds);

      existingIds.add(volunteerId);

      const plainPassword = customPass.length >= 6
        ? customPass
        : generateFriendlyPassword();

      try {
        const account = await repository.createVolunteerAccount({
          volunteer_id: volunteerId,
          display_name: name,
          email: email || null,
          phone: phone || null,
          role: role || "Check-in Desk",
          organization: organization || null,
          password_hash: await bcrypt.hash(plainPassword, 10),
        });

        let emailSent = false;
        if (sendEmailOption && email) {
          void emailService
            .sendVolunteerCredentials({
              recipient: email,
              name,
              volunteerId,
              password: plainPassword,
              role,
            })
            .then(async (sent) => {
              if (sent) {
                await repository.updateVolunteerAccount(account.id, {
                  credentials_sent_at: new Date().toISOString(),
                }).catch(() => {});
              }
            })
            .catch(() => {});
          emailSent = true;
        }

        imported.push({
          id: account.id,
          volunteer_id: volunteerId,
          display_name: name,
          email: email || null,
          phone: phone || null,
          role,
          organization: organization || null,
          generated_password: plainPassword,
          email_sent: emailSent,
        });
      } catch (err) {
        skipped.push({ row: rawRow, reason: err.message });
      }
    }

    res.status(201).json({
      imported_count: imported.length,
      skipped_count: skipped.length,
      imported,
      skipped,
    });
  });

  router.patch("/volunteers/:volunteerId", async (req, res) => {
    const id = parsePositiveInt(req.params.volunteerId, "volunteer id");
    const payload = parseSchema(volunteerAccountUpdateSchema, req.body || {});
    const account = await repository.updateVolunteerAccount(id, {
      display_name: payload.display_name,
      email: payload.email,
      phone: payload.phone,
      role: payload.role,
      organization: payload.organization,
      active: payload.active,
      certificate_status: payload.certificate_status,
      password_hash: payload.password ? await bcrypt.hash(payload.password, 10) : undefined,
    });
    if (!account) throw new NotFoundError("Volunteer account not found");
    res.json(toVolunteerAccountRead(account));
  });

  router.post("/volunteers/:volunteerId/send-credentials", async (req, res) => {
    const id = parsePositiveInt(req.params.volunteerId, "volunteer id");
    const account = await repository.getVolunteerAccountById(id);
    if (!account) throw new NotFoundError("Volunteer account not found");
    if (!account.email) {
      throw new ValidationError("This volunteer does not have an email address configured");
    }

    const newPassword = generateFriendlyPassword();
    await repository.updateVolunteerAccount(id, {
      password_hash: await bcrypt.hash(newPassword, 10),
      credentials_sent_at: new Date().toISOString(),
    });

    let emailSent = false;
    const emailPromise = emailService
      .sendVolunteerCredentials({
        recipient: account.email,
        name: account.display_name,
        volunteerId: account.volunteer_id,
        password: newPassword,
        role: account.role || "Check-in Desk",
      })
      .then(async (sent) => {
        if (sent) {
          await repository.updateVolunteerAccount(id, {
            credentials_sent_at: new Date().toISOString(),
          }).catch(() => {});
        }
        return sent;
      })
      .catch(() => false);

    emailSent = await Promise.race([
      emailPromise,
      new Promise((resolve) => setTimeout(() => resolve(false), 2500)),
    ]);

    res.json({
      success: true,
      email_sent: emailSent,
      generated_password: newPassword,
      volunteer_id: account.volunteer_id,
    });
  });

  router.get("/volunteers/:volunteerId/certificate-preview", async (req, res) => {
    const id = parsePositiveInt(req.params.volunteerId, "volunteer id");
    const account = await repository.getVolunteerAccountById(id);
    if (!account) throw new NotFoundError("Volunteer account not found");

    const settings = await repository.getSiteSettings();
    const certPdf = await generateVolunteerCertificatePdf({
      name: account.display_name,
      role: account.role || "Event Operations",
      eventDate: settings.event_date,
      venue: settings.event_location,
    });

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `inline; filename=\"nv-cyclothon-volunteer-certificate-${account.volunteer_id}.pdf\"`
    );
    res.send(certPdf);
  });

  router.post("/volunteers/:volunteerId/certificate-send", async (req, res) => {
    const id = parsePositiveInt(req.params.volunteerId, "volunteer id");
    const account = await repository.getVolunteerAccountById(id);
    if (!account) throw new NotFoundError("Volunteer account not found");
    if (!account.email) {
      throw new ValidationError("This volunteer does not have an email address configured");
    }

    const settings = await repository.getSiteSettings();
    const certPdf = await generateVolunteerCertificatePdf({
      name: account.display_name,
      role: account.role || "Event Operations",
      eventDate: settings.event_date,
      venue: settings.event_location,
    });

    const sent = await emailService.sendVolunteerCertificate({
      recipient: account.email,
      name: account.display_name,
      role: account.role || "Event Operations",
      certificatePdf: certPdf,
    });

    if (sent) {
      await repository.updateVolunteerAccount(id, {
        certificate_status: "issued",
        certificate_sent_at: new Date().toISOString(),
      });
    }

    res.json({
      success: true,
      sent,
      certificate_status: sent ? "issued" : account.certificate_status,
    });
  });

  router.get("/community/posts", async (req, res) => {
    const status = String(req.query.status || "pending").toLowerCase();
    if (!["pending", "approved", "rejected", "all"].includes(status)) {
      throw new ValidationError("Invalid status filter");
    }
    let items;
    if (status === "pending") {
      items = await repository.listPendingCommunityPosts(100);
    } else if (status === "approved") {
      items = await repository.listApprovedCommunityPosts(200);
    } else if (typeof repository.listCommunityPostsByStatus === "function") {
      items = await repository.listCommunityPostsByStatus(status, 200);
    } else {
      items = [];
    }
    res.json({
      status,
      items: items.map((item) => ({
        id: item.id,
        name: item.name,
        message: item.message,
        image_url: item.image_key
          ? (item.image_key.startsWith("http") ? item.image_key : `/api/admin/community/media/${item.image_key}`)
          : null,
        status: item.status,
        created_at: item.created_at,
        moderated_at: item.moderated_at,
        moderated_by: item.moderated_by,
        moderation_reason: item.moderation_reason,
        submitted_ip: item.submitted_ip,
      })),
    });
  });

  router.get("/community/media/:key", async (req, res, next) => {
    try {
      const post = await repository.getCommunityPostByImageKey(req.params.key);
      if (!post) {
        throw new NotFoundError("Media not found");
      }
      const { resolveCommunityImagePath } = require("../services/communityMedia");
      const target = resolveCommunityImagePath(config, req.params.key);
      if (!target) {
        throw new NotFoundError("Media not found");
      }
      res.set("Cache-Control", "private, no-store");
      res.type(post.image_content_type || "image/webp").sendFile(target);
    } catch (error) {
      next(error);
    }
  });

  router.post("/community/posts/:id/moderate", async (req, res) => {
    const postId = parsePositiveInt(req.params.id, "post id");
    const payload = parseSchema(communityModerationSchema, req.body || {});
    const record = await repository.moderateCommunityPost(postId, {
      status: payload.status,
      moderator: req.adminSession?.subject || "admin",
      reason: payload.reason || null,
    });
    if (payload.status === "rejected" && record.image_key) {
      deleteCommunityImage(config, record.image_key);
    }
    res.json({
      id: record.id,
      status: record.status,
      moderated_at: record.moderated_at,
      moderated_by: record.moderated_by,
      moderation_reason: record.moderation_reason,
    });
  });

  router.delete("/community/posts/:id", async (req, res) => {
    const postId = parsePositiveInt(req.params.id, "post id");
    const record = await repository.deleteCommunityPost(postId);
    if (!record) {
      throw new NotFoundError("Community post not found");
    }
    if (record.image_key && !record.image_key.startsWith("http")) {
      deleteCommunityImage(config, record.image_key);
    }
    res.json({
      success: true,
      id: record.id,
      message: "Community post permanently removed.",
    });
  });


  router.get("/registrations", async (req, res) => {
    const filters = {
      search: req.query.q || req.query.search || null,
      status: req.query.status || null,
      route: req.query.route || null,
      limit: req.query.limit ? Number.parseInt(req.query.limit, 10) : null,
      offset: req.query.offset ? Number.parseInt(req.query.offset, 10) : null,
    };
    const registrations = await repository.listRegistrations(filters);
    res.json(registrations);
  });

  router.post("/registrations/bulk-status", async (req, res) => {
    const payload = parseSchema(bulkStatusUpdateSchema, req.body);
    if (payload.status === "checked_in") {
      throw new ValidationError("Use the volunteer check-in workspace for checked-in status");
    }
    const result = await repository.bulkUpdateRegistrationStatus(
      payload.registration_ids,
      payload.status
    );
    res.json(result);
  });

  router.post("/registrations/bulk-batch", async (req, res) => {
    const payload = parseSchema(bulkBatchSchema, req.body);
    const result = await repository.bulkAssignCyclothonBatch(
      payload.registration_ids,
      payload.batch_name
    );
    res.json(result);
  });

  router.post("/registrations/roster-match", async (req, res) => {
    await runMulter(rosterUpload, req, res);
    if (!req.file) {
      throw new ValidationError("Upload a roster file");
    }

    const rows = await parseRosterRows(req.file);
    const contacts = await repository.listRegistrationContacts();
    const byEmail = new Map(
      contacts.map((item) => [String(item.email || "").trim().toLowerCase(), item.id])
    );
    const byId = new Map(contacts.map((item) => [String(item.id), item.id]));

    const matchedIds = new Set();
    let unmatched = 0;

    if (rows.length === 1 && rows[0].__pdf__) {
      let text;
      try {
        const parsed = await pdfParse(rows[0].__content__);
        text = parsed.text || "";
      } catch {
        throw new UnsupportedMediaTypeError("Unable to read this PDF roster");
      }
      const emails = text.match(EMAIL_REGEX) || [];
      for (const email of emails) {
        const normalized = email.trim().toLowerCase();
        const matchedId = byEmail.get(normalized);
        if (matchedId) {
          matchedIds.add(matchedId);
        } else {
          unmatched += 1;
        }
      }
    } else {
      for (const row of rows) {
        const normalized = normalizeRosterRow(row);
        const email = String(
          normalized.email || normalized.email_address || ""
        )
          .trim()
          .toLowerCase();
        const riderId = String(
          normalized.rider_id || normalized.registration_id || normalized.id || ""
        ).trim();

        const matchedId = byEmail.get(email) || byId.get(riderId);
        if (matchedId) {
          matchedIds.add(matchedId);
        } else if (email || riderId) {
          unmatched += 1;
        }
      }
    }

    res.json({
      matched_ids: Array.from(matchedIds).sort((a, b) => a - b),
      matched: matchedIds.size,
      unmatched,
    });
  });

  router.post("/registrations/certificates", async (req, res) => {
    await runMulter(certificateUpload, req, res);

    if (!req.file) {
      throw new ValidationError("Upload a PDF certificate file");
    }

    let registrationIds;
    try {
      registrationIds = JSON.parse(req.body.registration_ids || "[]");
    } catch {
      throw new ValidationError("registration_ids must be a JSON array");
    }

    const ids = [...new Set(registrationIds)]
      .map((item) => Number.parseInt(String(item), 10))
      .filter((item) => Number.isInteger(item) && item > 0)
      .sort((a, b) => a - b);

    if (!ids.length) {
      throw new ValidationError("Select at least one participant");
    }

    const filename = String(req.file.originalname || "").toLowerCase();
    if (!filename.endsWith(".pdf")) {
      throw new UnsupportedMediaTypeError("Upload a PDF certificate file");
    }
    if (!req.file.buffer.slice(0, 5).equals(Buffer.from("%PDF-"))) {
      throw new UnsupportedMediaTypeError("Invalid PDF certificate file");
    }

    const registrations = await repository.getRegistrationsByIds(ids);
    const eligible = registrations.filter((item) => item.status === "checked_in");

    await Promise.all(
      eligible.map(async (registration) => {
        const sent = await emailService.sendParticipationCertificate({
          recipient: registration.email,
          name: registration.full_name,
          riderId: riderId(registration),
          route: registration.ride_category,
          certificatePdf: req.file.buffer,
        });
        await repository.recordParticipationCertificate(registration.id, sent);
        await recordDelivery(registration, "certificate", "Congratulations on completing NV Cyclothon 2026", sent);
      })
    );

    const queuedIds = eligible.map((item) => item.id);
    res.status(202).json({
      queued: eligible.length,
      queued_ids: queuedIds,
      skipped: registrations.length - eligible.length,
      skipped_ids: registrations
        .filter((item) => !queuedIds.includes(item.id))
        .map((item) => item.id),
      missing_ids: ids.filter((id) => !registrations.some((item) => item.id === id)),
    });
  });

  router.post("/registrations/certificates/generate", async (req, res) => {
    if (!Array.isArray(req.body)) {
      throw new ValidationError("registration_ids must be an array");
    }

    const ids = [...new Set(req.body)]
      .map((item) => Number.parseInt(String(item), 10))
      .filter((item) => Number.isInteger(item) && item > 0)
      .sort((a, b) => a - b);
    if (!ids.length) {
      throw new ValidationError("Select at least one participant");
    }

    const [settings, registrations] = await Promise.all([
      repository.getSiteSettings(),
      repository.getRegistrationsByIds(ids),
    ]);
    const eligible = registrations.filter((item) => item.status === "checked_in");
    const eligibleIds = eligible.map((item) => item.id);
    const queuedIds = eligibleIds;
    const skipped = registrations.length - eligible.length;
    const skippedIds = registrations.filter((item) => !queuedIds.includes(item.id)).map((item) => item.id);
    const missingIds = ids.filter((id) => !registrations.some((item) => item.id === id));

    if (jobQueue) {
      const job = await jobQueue.enqueue("certificates_generate", {
        registration_ids: eligibleIds,
      });
      return res.status(202).json({
        job_id: job.id,
        status: "queued",
        queued: eligible.length,
        queued_ids: queuedIds,
        skipped,
        skipped_ids: skippedIds,
        missing_ids: missingIds,
        message: "Certificate generation queued as durable background job",
      });
    }

    const sentIds = [];
    const failedIds = [];
    await mapWithConcurrency(eligible, 5, async (registration) => {
      const certificatePdf = await getCachedCertificate(config, repository, registration, settings);
      const sent = await emailService.sendParticipationCertificate({
        recipient: registration.email,
        name: registration.full_name,
        riderId: riderId(registration),
        route: registration.ride_category,
        certificatePdf,
      });
      await repository.recordParticipationCertificate(registration.id, sent);
      await recordDelivery(registration, "certificate", "Congratulations on completing NV Cyclothon 2026", sent);
      (sent ? sentIds : failedIds).push(registration.id);
    });

    res.status(202).json({
      queued: eligible.length,
      queued_ids: queuedIds,
      skipped,
      skipped_ids: skippedIds,
      missing_ids: missingIds,
      sent_ids: sentIds,
      failed_ids: failedIds,
    });
  });

  router.get("/registrations/:registrationId/certificate-preview", async (req, res) => {
    const registrationId = parsePositiveInt(req.params.registrationId, "registration id");
    const registration = await repository.getRegistrationById(registrationId);
    if (!registration) {
      throw new NotFoundError("Record not found");
    }
    if (registration.status !== "checked_in") {
      throw new ConflictError(
        "Only checked-in participants are eligible for certificates"
      );
    }

    const certificatePdf = await getCachedCertificate(config, repository, registration);

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `inline; filename=\"nv-cyclothon-certificate-${registration.id}.pdf\"`
    );
    res.send(certificatePdf);
  });

  router.post("/registrations/bibs/generate", async (req, res) => {
    const ids = parseBibIds(req.body);
    const result = await repository.assignBibNumbers(ids);
    res.json(result);
  });

  router.post("/registrations/bibs/pdf", async (req, res) => {
    const ids = parseBibIds(req.body);
    if (ids.length > 250) throw new ValidationError('Download up to 250 bibs per PDF');
    const registrations = await repository.getRegistrationsByIds(ids);
    if (registrations.length !== ids.length) throw new NotFoundError('One or more participants were not found');
    if (registrations.some((r) => !r.bib_number || r.payment_status !== 'paid' || r.status === 'cancelled')) {
      throw new ConflictError('Every participant must have an assigned bib and a paid, active registration');
    }
    for (const registration of registrations) {
      registration.checkin_token = await repository.getOrCreateCheckinToken(registration.id);
    }
    const settings = await repository.getSiteSettings();
    const pdf = await generateBibPdf(registrations, { eventDate: settings.event_date, qrPrefix: config.checkinQrPrefix });
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="nv-cyclothon-bibs.pdf"', 'Cache-Control': 'no-store' });
    res.send(pdf);
  });

  router.post("/registrations/rider-passes/generate", async (req, res) => {
    if (!Array.isArray(req.body)) {
      throw new ValidationError("registration_ids must be an array");
    }
    const ids = [...new Set(req.body)]
      .map((item) => Number.parseInt(String(item), 10))
      .filter((item) => Number.isInteger(item) && item > 0)
      .sort((a, b) => a - b);
    if (!ids.length) throw new ValidationError("Select at least one participant");

    const [settings, registrations] = await Promise.all([
      repository.getSiteSettings(),
      repository.getRegistrationsByIds(ids),
    ]);
    const eligible = registrations.filter((item) => item.payment_status === "paid" && item.status !== "cancelled");
    const eligibleIds = eligible.map((item) => item.id);
    await repository.assignBibNumbers(eligibleIds);
    const queuedIds = eligibleIds;
    const skipped = registrations.length - eligible.length;
    const skippedIds = registrations.filter((item) => !queuedIds.includes(item.id)).map((item) => item.id);
    const missingIds = ids.filter((id) => !registrations.some((item) => item.id === id));

    if (jobQueue) {
      const job = await jobQueue.enqueue("passes_generate", {
        registration_ids: eligibleIds,
      });
      return res.status(202).json({
        job_id: job.id,
        status: "queued",
        queued: eligible.length,
        queued_ids: queuedIds,
        skipped,
        skipped_ids: skippedIds,
        missing_ids: missingIds,
        message: "Rider pass generation queued as durable background job",
      });
    }

    const sentIds = [];
    const failedIds = [];
    await mapWithConcurrency(eligible, 5, async (registration) => {
      registration.checkin_token = await repository.getOrCreateCheckinToken(registration.id);
      const checkinPayload = registration.checkin_token
        ? `${config.checkinQrPrefix}${registration.checkin_token}`
        : "";
      const riderPassPdf = await getCachedRiderPass(config, repository, registration, checkinPayload, settings);
      const sent = await emailService.sendRiderPass({ recipient: registration.email, registration, riderPassPdf });
      await repository.recordRiderPass(registration.id, sent);
      await recordDelivery(registration, "rider_pass", "Your official NV Cyclothon 2026 rider pass", sent);
      (sent ? sentIds : failedIds).push(registration.id);
    });
    res.status(202).json({
      queued: eligible.length,
      queued_ids: queuedIds,
      skipped,
      skipped_ids: skippedIds,
      missing_ids: missingIds,
      sent_ids: sentIds,
      failed_ids: failedIds,
    });
  });

  router.get("/registrations/:registrationId/rider-pass-preview", async (req, res) => {
    const registrationId = parsePositiveInt(req.params.registrationId, "registration id");
    const registration = await repository.getRegistrationById(registrationId);
    if (!registration) throw new NotFoundError("Record not found");
    if (registration.payment_status !== "paid" || registration.status === "cancelled") {
      throw new ConflictError("Only paid, active participants are eligible for rider passes");
    }
    registration.checkin_token = await repository.getOrCreateCheckinToken(registration.id);
    const riderPassPdf = await getCachedRiderPass(
      config,
      repository,
      registration,
      registration.checkin_token ? `${config.checkinQrPrefix}${registration.checkin_token}` : ""
    );
    await repository.recordRiderPass(registration.id, false);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename=\"nv-cyclothon-rider-pass-${registration.id}.pdf\"`);
    res.send(riderPassPdf);
  });

  router.patch("/registrations/:registrationId", async (req, res) => {
    const registrationId = parsePositiveInt(req.params.registrationId, "registration id");
    const payload = parseSchema(statusUpdateSchema, req.body);
    if (payload.status === "checked_in") {
      throw new ValidationError("Use the volunteer check-in workspace for checked-in status");
    }
    const registration = await repository.updateRegistrationStatus(
      registrationId,
      payload.status
    );
    if (!registration) {
      throw new NotFoundError("Record not found");
    }
    res.json(registration);
  });

  router.patch("/registrations/:registrationId/guardian-consent", async (req, res) => {
    const registrationId = parsePositiveInt(req.params.registrationId, "registration id");
    const payload = normalizeGuardianConsentInput(parseSchema(guardianConsentUpdateSchema, req.body));
    const registration = await repository.updateGuardianConsent(registrationId, payload);
    if (!registration) throw new NotFoundError("Under-18 registration not found");
    res.json(registration);
  });

  router.post("/registrations/:registrationId/follow-up-link", async (req, res) => {
    const registrationId = parsePositiveInt(req.params.registrationId, "registration id");
    const registration = await repository.getRegistrationById(registrationId);
    if (!registration) throw new NotFoundError("Participant not found");
    const result = await sendRegistrationFollowupLink({ config, repository, emailService, registration });
    res.json({ sent: result.sent, form_url: result.formUrl, expires_at: result.expiresAt.toISOString() });
  });

  router.post("/event-updates/email", async (req, res) => {
    const payload = parseSchema(eventUpdateEmailSchema, req.body);
    const registrations = await repository.listRegistrations();
    const audience = registrations.filter((registration) =>
      (payload.filter_category === "all" || registration.ride_category === payload.filter_category) &&
      (payload.purpose !== "registration_details" || needsRegistrationFollowup(registration))
    );
    const recipients = [...new Set(audience.map((registration) => String(registration.email || "").trim()).filter(Boolean))];

    if (jobQueue) {
      const job = await jobQueue.enqueue("event_update_email", {
        subject: payload.subject,
        message: payload.message,
        filter_category: payload.filter_category,
        purpose: payload.purpose,
      });
      return res.status(202).json({
        job_id: job.id,
        status: "queued",
        queued_recipients: recipients.length,
        message: "Broadcast email queued as durable background job",
      });
    }

    if (payload.purpose === "registration_details") {
      let sent = 0;
      let failed = 0;
      for (const registration of audience) {
        try {
          const result = await sendRegistrationFollowupLink({ config, repository, emailService, registration });
          if (result.sent) sent += 1;
          else failed += 1;
        } catch {
          failed += 1;
        }
      }
      return res.status(202).json({ queued_recipients: audience.length, sent_recipients: sent, failed_recipients: failed });
    }

    await emailService.sendEventUpdate({
      recipients,
      subject: payload.subject,
      message: payload.message,
    });
    res.status(202).json({ queued_recipients: recipients.length });
  });

  const offerCrud = createCrudHandlers({
    list: () => repository.listOffers(),
    create: (payload) => repository.createOffer(payload),
    update: (id, payload) => repository.updateOffer(id, payload),
    remove: (id) => repository.deleteOffer(id),
    parseCreate: (body) => normalizeOfferInput(parseSchema(offerSchema, body)),
    parseUpdate: (body) => normalizeOfferInput(parseSchema(offerSchema, body)),
  });

  router.get("/offers", offerCrud.list);
  router.post("/offers", offerCrud.create);
  router.put("/offers/:itemId", offerCrud.update);
  router.delete("/offers/:itemId", offerCrud.remove);

  const chiefGuestCrud = createCrudHandlers({
    list: () => repository.listChiefGuests(),
    create: (payload) => repository.createChiefGuest(payload),
    update: (id, payload) => repository.updateChiefGuest(id, payload),
    remove: (id) => repository.deleteChiefGuest(id),
    parseCreate: (body) => normalizeChiefGuestInput(parseSchema(chiefGuestSchema, body)),
    parseUpdate: (body) => normalizeChiefGuestInput(parseSchema(chiefGuestSchema, body)),
  });

  router.get("/chief-guests", chiefGuestCrud.list);
  router.post("/chief-guests", chiefGuestCrud.create);
  router.put("/chief-guests/:itemId", chiefGuestCrud.update);
  router.delete("/chief-guests/:itemId", chiefGuestCrud.remove);

  const organizingMemberCrud = createCrudHandlers({
    list: () => repository.listOrganizingMembers(),
    create: (payload) => repository.createOrganizingMember(payload),
    update: (id, payload) => repository.updateOrganizingMember(id, payload),
    remove: (id) => repository.deleteOrganizingMember(id),
    parseCreate: (body) => normalizeOrganizingMemberInput(parseSchema(organizingMemberSchema, body)),
    parseUpdate: (body) => normalizeOrganizingMemberInput(parseSchema(organizingMemberSchema, body)),
  });

  router.get("/organizing-members", organizingMemberCrud.list);
  router.post("/organizing-members", organizingMemberCrud.create);
  router.put("/organizing-members/:itemId", organizingMemberCrud.update);
  router.delete("/organizing-members/:itemId", organizingMemberCrud.remove);

  const sponsorshipTierCrud = createCrudHandlers({
    list: () => repository.listSponsorshipTiers(),
    create: (payload) => repository.createSponsorshipTier(payload),
    update: (id, payload) => repository.updateSponsorshipTier(id, payload),
    remove: (id) => repository.deleteSponsorshipTier(id),
    parseCreate: (body) => parseSchema(sponsorshipTierSchema, body),
    parseUpdate: (body) => parseSchema(sponsorshipTierSchema, body),
  });
  router.get("/sponsorship-tiers", sponsorshipTierCrud.list);
  router.post("/sponsorship-tiers", sponsorshipTierCrud.create);
  router.put("/sponsorship-tiers/:itemId", sponsorshipTierCrud.update);
  router.delete("/sponsorship-tiers/:itemId", sponsorshipTierCrud.remove);

  const galleryItemCrud = createCrudHandlers({
    list: () => repository.listGalleryItems(),
    create: (payload) => repository.createGalleryItem(payload),
    update: (id, payload) => repository.updateGalleryItem(id, payload),
    remove: (id) => repository.deleteGalleryItem(id),
    parseCreate: (body) => normalizeGalleryItemInput(parseSchema(galleryItemSchema, body)),
    parseUpdate: (body) => normalizeGalleryItemInput(parseSchema(galleryItemSchema, body)),
  });

  router.get("/gallery", galleryItemCrud.list);
  router.post("/gallery", galleryItemCrud.create);
  router.post("/gallery/batch", async (req, res) => {
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    if (rawItems.length === 0) {
      throw new ValidationError("Provide at least one photograph to save");
    }
    const created = [];
    for (const raw of rawItems) {
      const parsed = normalizeGalleryItemInput(parseSchema(galleryItemSchema, raw));
      const record = await repository.createGalleryItem(parsed);
      created.push(record);
    }
    res.status(201).json({ count: created.length, items: created });
  });
  router.put("/gallery/:itemId", galleryItemCrud.update);
  router.delete("/gallery/:itemId", galleryItemCrud.remove);

  const delegationCrud = createCrudHandlers({
    list: () => repository.listDelegations(),
    create: (payload) => repository.createDelegation(payload),
    update: (id, payload) => repository.updateDelegation(id, payload),
    remove: (id) => repository.deleteDelegation(id),
    parseCreate: (body) => normalizeDelegationInput(parseSchema(delegationSchema, body)),
    parseUpdate: (body) => normalizeDelegationInput(parseSchema(delegationSchema, body)),
  });

  router.get("/delegations", delegationCrud.list);
  router.post("/delegations", delegationCrud.create);
  router.put("/delegations/:itemId", delegationCrud.update);
  router.delete("/delegations/:itemId", delegationCrud.remove);

  // --- Partner Applications ---
  router.post('/partner-applications', async (req, res) => {
    const payload = normalizePartnerApplicationInput(parseSchema(partnerApplicationSchema, req.body));
    if (payload.sponsorship_tier_id) {
      const tier = await repository.getSponsorshipTierById(payload.sponsorship_tier_id);
      if (tier) {
        payload.package_name = tier.name;
        payload.application_fee_paise = tier.amount_paise || 0;
      }
    }
    const item = await repository.createPartnerApplication({ ...payload, status: 'SUBMITTED' });
    adminEvents.publish({ type: "partners", action: "created", id: item.id });
    adminEvents.publish({ type: "analytics", action: "updated" });
    res.status(201).json(item);
  });

  router.get('/partner-applications', async (req, res) => {
    const status = req.query.status || null;
    const search = req.query.search || null;
    const requestedLimit = Number.parseInt(req.query.limit, 10);
    const limit = Number.isInteger(requestedLimit) && requestedLimit > 0 ? Math.min(requestedLimit, 100) : null;
    const items = await repository.listPartnerApplications({ status, search, limit });
    res.json(items);
  });

  router.get('/partner-applications/export', async (req, res) => {
    const items = await repository.listPartnerApplications();
    const headers = [
      'Ref Number', 'Company Name', 'Contact Name', 'Email', 'Phone',
      'Package', 'Partnership Type', 'Status', 'Payment Status', 'Created At'
    ];
    const escapeCsv = escapeCsvCell;
    const rows = items.map(item => [
      escapeCsv(item.application_number || `NV-26-P-${item.id}`),
      escapeCsv(item.company_name),
      escapeCsv(item.contact_name),
      escapeCsv(item.email),
      escapeCsv(item.phone),
      escapeCsv(item.package_name || item.tier_name || 'Custom'),
      escapeCsv(item.partnership_type),
      escapeCsv(item.status),
      escapeCsv(item.payment_status),
      escapeCsv(item.created_at),
    ].join(','));
    const csvContent = [headers.join(','), ...rows].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="nv_cyclothon_partners.csv"');
    res.send(csvContent);
  });

  router.get('/partner-applications/:id', async (req, res) => {
    const id = parsePositiveInt(req.params.id, 'application id');
    const item = await repository.getPartnerApplicationById(id);
    if (!item) throw new NotFoundError('Partner application not found');
    res.json(item);
  });

  router.post(['/partner-applications/:id/review', '/partner-applications/:id/status'], async (req, res) => {
    const id = parsePositiveInt(req.params.id, 'application id');
    const payload = parseSchema(partnerVendorReviewSchema, req.body);
    const existing = await repository.getPartnerApplicationById(id);
    if (!existing) throw new NotFoundError('Partner application not found');
    const updated = await repository.updatePartnerApplicationStatus(id, {
      status: payload.status,
      reviewer: req.adminSession.subject,
      notes: payload.notes,
    });
    adminEvents.publish({ type: "partners", action: "updated", id });
    adminEvents.publish({ type: "analytics", action: "updated" });
    // Send email notification on approval or rejection
    try {
      const normalizedStatus = String(payload.status).toLowerCase();
      if (normalizedStatus === 'approved') {
        await emailService.sendPartnerApprovalNotification(updated);
      } else if (normalizedStatus === 'rejected') {
        await emailService.sendPartnerRejectionNotification(updated);
      }
    } catch (emailErr) {
      console.error('Partner review email failed:', emailErr);
    }
    res.json(updated);
  });

  router.get('/partner-applications/:id/deliverables', async (req, res) => {
    const id = parsePositiveInt(req.params.id, 'application id');
    const deliverables = await repository.listPartnerDeliverables(id);
    res.json(deliverables);
  });

  router.patch('/partner-applications/:id/deliverables/:deliverableId', async (req, res) => {
    const partnerId = parsePositiveInt(req.params.id, 'application id');
    const deliverableId = parsePositiveInt(req.params.deliverableId, 'deliverable id');
    if (!['PENDING','COMPLETED'].includes(req.body?.status) || (req.body.notes != null && (typeof req.body.notes !== 'string' || req.body.notes.length > 2000))) throw new ValidationError('Choose Pending or Completed and keep notes under 2,000 characters.');
    const updated = await repository.updatePartnerDeliverable(deliverableId, {
      status:req.body.status, notes:req.body.notes, partnerId,
    });
    if (!updated) throw new NotFoundError('Deliverable not found for this partner');
    adminEvents.publish({type:'partners',action:'deliverable_updated',id:partnerId});
    res.json(updated);
  });

  router.get('/partner-applications/:id/logo', async (req, res) => {
    const id = parsePositiveInt(req.params.id, 'application id');
    const item = await repository.getPartnerApplicationById(id);
    if (!item || !item.logo_key) throw new NotFoundError('Logo not found');
    if (item.logo_key.startsWith('http://') || item.logo_key.startsWith('https://')) {
      return res.redirect(item.logo_key);
    }
    const cleanKey = item.logo_key.replace(/^\/api\/media\//, '');
    const mediaService = createPartnerVendorMediaService(config);
    const filePath = mediaService.getFilePath(cleanKey);
    if (!fs.existsSync(filePath)) throw new NotFoundError('Logo not found');
    res.setHeader('Content-Type', item.logo_content_type || 'image/webp');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(filePath);
  });

  // --- Vendor Applications ---
  router.post('/vendor-applications', async (req, res) => {
    const payload = normalizeVendorApplicationInput(parseSchema(vendorApplicationSchema, req.body));
    const item = await repository.createVendorApplication({ ...payload, status: 'SUBMITTED', stall_fee_paise: 0 });
    adminEvents.publish({ type: "vendors", action: "created", id: item.id });
    adminEvents.publish({ type: "analytics", action: "updated" });
    res.status(201).json(item);
  });

  router.get('/vendor-applications', async (req, res) => {
    const status = req.query.status || null;
    const search = req.query.search || null;
    const requestedLimit = Number.parseInt(req.query.limit, 10);
    const limit = Number.isInteger(requestedLimit) && requestedLimit > 0 ? Math.min(requestedLimit, 100) : null;
    const items = await repository.listVendorApplications({ status, search, limit });
    res.json(items);
  });

  router.get('/vendor-applications/export', async (req, res) => {
    const items = await repository.listVendorApplications();
    const headers = [
      'Ref Number', 'Business Name', 'Representative', 'Email', 'Phone',
      'Category', 'Status', 'Electricity', 'Water', 'Staff Count', 'Created At'
    ];
    const escapeCsv = escapeCsvCell;
    const rows = items.map(item => [
      escapeCsv(item.application_number || `NV-26-V-${item.id}`),
      escapeCsv(item.business_name),
      escapeCsv(item.representative_name || item.contact_name),
      escapeCsv(item.email),
      escapeCsv(item.phone),
      escapeCsv(item.category),
      escapeCsv(item.status),
      escapeCsv(item.electricity_required ? 'Yes' : 'No'),
      escapeCsv(item.water_required ? 'Yes' : 'No'),
      escapeCsv(item.staff_count || 1),
      escapeCsv(item.created_at),
    ].join(','));
    const csvContent = [headers.join(','), ...rows].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="nv_cyclothon_vendors.csv"');
    res.send(csvContent);
  });

  router.get('/vendor-applications/:id', async (req, res) => {
    const id = parsePositiveInt(req.params.id, 'application id');
    const item = await repository.getVendorApplicationById(id);
    if (!item) throw new NotFoundError('Vendor application not found');
    res.json(item);
  });

  router.post(['/vendor-applications/:id/review', '/vendor-applications/:id/status'], async (req, res) => {
    const id = parsePositiveInt(req.params.id, 'application id');
    const payload = parseSchema(partnerVendorReviewSchema, req.body);
    const existing = await repository.getVendorApplicationById(id);
    if (!existing) throw new NotFoundError('Vendor application not found');
    const updated = await repository.updateVendorApplicationStatus(id, {
      status: payload.status,
      reviewer: req.adminSession.subject,
      notes: payload.notes,
    });
    adminEvents.publish({ type: "vendors", action: "updated", id });
    adminEvents.publish({ type: "analytics", action: "updated" });
    try {
      const normalizedStatus = String(payload.status).toLowerCase();
      if (normalizedStatus === 'approved') {
        await emailService.sendVendorApprovalNotification(updated);
      } else if (normalizedStatus === 'rejected') {
        await emailService.sendVendorRejectionNotification(updated);
      }
    } catch (emailErr) {
      console.error('Vendor review email failed:', emailErr);
    }
    res.json(updated);
  });

  router.get('/vendor-applications/:id/document', async (req, res) => {
    const id = parsePositiveInt(req.params.id, 'application id');
    const item = await repository.getVendorApplicationById(id);
    if (!item || !item.document_key) throw new NotFoundError('Document not found');
    if (item.document_key.startsWith('http://') || item.document_key.startsWith('https://')) {
      return res.redirect(item.document_key);
    }
    const cleanKey = item.document_key.replace(/^\/api\/media\//, '');
    const mediaService = createPartnerVendorMediaService(config);
    const filePath = mediaService.getFilePath(cleanKey);
    if (!fs.existsSync(filePath)) throw new NotFoundError('Document not found');
    res.setHeader('Content-Type', item.document_content_type || 'application/pdf');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(filePath);
  });

  return router;
}

module.exports = {
  createAdminRouter,
};
