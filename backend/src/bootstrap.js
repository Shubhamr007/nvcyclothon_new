const { loadConfig } = require("./config");
const { CATALOGUE } = require("./constants");
const { createRepository } = require("./db");
const { createApp } = require("./app");
const { createEmailService } = require("./services/email");
const { createCashfreeService } = require("./services/cashfree");

async function buildApplication({ env = process.env, logger = console } = {}) {
  const config = loadConfig(env);
  const repository = createRepository(config);

  await repository.init();
  if (config.seedDefaultsOnStartup) {
    await repository.seedProducts(CATALOGUE);
    await repository.seedOrganizingMembers();
    await repository.seedSponsorshipTiers();
    await repository.seedGalleryItems();
  }
  await repository.ensureAdminUser(config.adminUsername, config.adminBootstrapPassword);

  const { initRagTable } = require("./db/ragRepository");
  const { initKnowledgeBase } = require("./services/rag");
  await initRagTable(repository);
  void initKnowledgeBase(config, repository).catch(() => {});

  let adminEventBridge;
  if (repository.pool) {
    const { createAdminEventBridge } = require('./services/adminEventBridge');
    adminEventBridge = createAdminEventBridge({ pool: repository.pool, logger });
    await adminEventBridge.start();
  }

  const emailService = createEmailService(config, logger);
  const cashfreeService = createCashfreeService(config);
  const { app, rateLimiter, jobQueue, jobsReady } = createApp({
    config,
    repository,
    emailService,
    cashfreeService,
    logger,
  });

  await jobsReady;
  await jobQueue.start();

  return {
    app,
    config,
    repository,
    resetRateLimits() {
      rateLimiter.reset();
    },
    async close() {
      await jobQueue.stop();
      await adminEventBridge?.stop();
      await repository.close();
    },
  };
}

module.exports = {
  buildApplication,
};
