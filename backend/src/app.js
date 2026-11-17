const {authorizeAdmin,requirePermission} = require("./services/adminPermissions");
const {auditRequest} = require("./services/adminAudit");
const crypto = require("crypto");
const { requireSessionOrigin, createBrowserSession, restoreBrowserSession, revokeBrowserSession } = require('./services/adminBrowserSession');
const bcrypt = require("bcryptjs");
const express = require("express");
const { createRateLimiter } = require("./middleware/rateLimit");
const { setupAppSecurity, setupErrorHandler } = require("./middleware/appSecurity");
const { UnauthorizedError } = require("./errors");
const {
  requireAdmin,
} = require("./services/security");
const {
  parseSchema,
  adminLoginSchema,
} = require("./services/validation");
const { createProductsRouter } = require("./routes/products");
const { createOrdersRouter } = require("./routes/orders");
const { createCyclothonRouter } = require("./routes/cyclothon");
const { createCheckinRouter } = require("./routes/checkin");
const { createUploadsRouter } = require("./routes/uploads");
const { createAdminRouter } = require("./routes/admin");
const { createAdminSyncRouter, wrapRepositoryForSync } = require("./routes/adminSync");
const { createAiRouter } = require("./routes/ai");
const { createContentRouter } = require("./routes/content");
const { createCommunityRouter } = require("./routes/community");
const { createPartnersRouter } = require("./routes/partners");
const { createVendorsRouter } = require("./routes/vendors");
const { createMediaRouter } = require("./routes/media");
const { createStorageService } = require("./services/storage");
const { getJobQueue } = require("./services/jobQueue");
const { registerStandardJobHandlers } = require("./services/jobHandlers");
const { createJobRouter } = require("./routes/jobs");
const { initBackgroundJobsTable, attachJobMethods } = require("./db/jobRepository");

function createApp({ config, repository, emailService, cashfreeService, logger = console }) {
  const app = express();
  const syncedRepository = wrapRepositoryForSync(repository);
  const rateLimiter = createRateLimiter({ repository: syncedRepository, config });
  const storageService = createStorageService(config);

  attachJobMethods(syncedRepository);
  const jobsReady = initBackgroundJobsTable(syncedRepository);
  jobsReady.catch(() => {});

  const jobQueue = getJobQueue({ repository: syncedRepository, logger });
  registerStandardJobHandlers(jobQueue, { config, repository: syncedRepository, emailService });

  setupAppSecurity(app, config, logger);

  app.post("/api/admin/session", async (req, res, next) => {
    try {
      requireSessionOrigin(req, config);
      const key = req.ip || req.connection?.remoteAddress || "unknown";
      await rateLimiter.checkAsync({
        scope: "admin",
        key,
        maximum: 10,
        seconds: 900,
        message: "Too many admin access attempts. Try again in 15 minutes.",
      });

      const payload = parseSchema(adminLoginSchema, req.body);
      const adminUser = await repository.getAdminUser(payload.username || config.adminUsername);
      // Keep unknown/disabled account checks on the password-hashing path too.
      const compared = await bcrypt.compare(payload.admin_key, adminUser?.password_hash || '$2b$12$v4uJ90rYyGUvMBD1Wwc9eOS6h4uVYsowl.drQMGjxcS.exNJVj5m6');
      const passwordMatches = Boolean(adminUser?.active && compared);
      if (!passwordMatches) {
        throw new UnauthorizedError("Invalid administrator credentials");
      }

      res.json(await createBrowserSession(req, res, repository, config, adminUser));
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/admin/session/refresh", async (req, res, next) => {
    try {
      requireSessionOrigin(req, config);
      await rateLimiter.checkAsync({ scope: 'admin-refresh', key: req.ip || 'unknown', maximum: 120, seconds: 60 });
      res.json(await restoreBrowserSession(req, res, repository, config));
    } catch (error) { next(error); }
  });

  app.post("/api/admin/session/logout", async (req, res, next) => {
    try {
      requireSessionOrigin(req, config);
      await revokeBrowserSession(req, res, repository, config);
      res.status(204).end();
    } catch (error) { next(error); }
  });

  app.use("/api/products", createProductsRouter({ config, repository:syncedRepository }));
  app.use("/api/orders", createOrdersRouter({ config, repository, rateLimiter }));
  app.use(
    "/api/cyclothon",
    createCyclothonRouter({ config, repository, emailService, cashfreeService, rateLimiter })
  );

  const partnersRouter = createPartnersRouter({
    config,
    repository,
    emailService,
    cashfreeService,
    rateLimiter,
  });
  app.use("/api/partners", partnersRouter);
  app.use("/api/partnerships", partnersRouter);

  app.use(
    "/api/vendors",
    createVendorsRouter({ config, repository, emailService, cashfreeService, rateLimiter })
  );

  app.use("/api/checkin", createCheckinRouter({ config, repository, rateLimiter }));

  const mediaModule = createMediaRouter({ config, storageService, rateLimiter });
  app.use("/api/media", mediaModule.deliveryRouter);
  app.use("/api/uploads/image", mediaModule.uploadRouter);

  const uploadsModule = createUploadsRouter({ config, repository:syncedRepository });
  app.use("/api/uploads", requireAdmin(config, repository), requirePermission("*"), auditRequest, uploadsModule.router);

  // Authenticate once before dispatching Admin subrouters (including SSE/jobs/AI).
  app.use("/api/admin", requireAdmin(config, repository), authorizeAdmin, auditRequest);
  app.use(
    "/api/admin",
    createAdminSyncRouter({ repository: syncedRepository })
  );

  app.use(
    "/api/admin/jobs",
    createJobRouter({ jobQueue })
  );

  app.use(
    "/api/admin",
    createAdminRouter({
      config,
      repository: syncedRepository,
      emailService,
      jobQueue,
      logger,
      rateLimiter,
    })
  );

  app.use(
    "/api/admin/ai",
    createAiRouter({ config, repository: syncedRepository })
  );

  app.use("/api/content", createContentRouter({ repository, config }));
  app.use(
    "/api/community",
    createCommunityRouter({ config, repository, rateLimiter, emailService, logger })
  );

  app.get("/api/gallery", async (_req, res, next) => {
    try {
      res.json(await repository.listPublicGalleryItems());
    } catch (e) {
      next(e);
    }
  });

  app.get(["/health", "/api/health"], (_req, res) => {
    res.json({ status: "ok", service: config.appName });
  });

  app.get(["/ready", "/api/ready"], async (_req,res,next) => {
    try {
      await jobsReady;
      if (repository.pool) await repository.pool.query("SELECT 1");
      res.json({status:"ready"});
    } catch { next(new (require("./errors").ApiError)(503,"The service is not ready yet.")); }
  });

  setupErrorHandler(app, logger);

  return { app, rateLimiter, jobQueue, jobsReady };
}

module.exports = {
  createApp,
};
