const {hasPermission} = require("../services/adminPermissions");
const express = require("express");
const { ValidationError, NotFoundError } = require("../errors");

function createJobRouter({ jobQueue }) {
  const router = express.Router();

  router.get("/", async (req, res, next) => {
    try {
      const { limit, status, type } = req.query;
      const jobs = await jobQueue.listJobs({
        limit: limit ? Number(limit) : 50,
        status: status ? String(status).trim() : undefined,
        type: type ? String(type).trim() : undefined,
        summary: req.query.summary === "true",
        owner: hasPermission(req.adminSession,"*") ? undefined : req.adminSession.subject,
      });
      res.json({ jobs, count: jobs.length });
    } catch (err) {
      next(err);
    }
  });

  router.get("/:jobId", async (req, res, next) => {
    try {
      const { jobId } = req.params;
      const job = await jobQueue.getJob(jobId);
      if (!job || !hasPermission(req.adminSession,"*") && job.created_by !== req.adminSession.subject) {
        throw new NotFoundError(`Background job '${jobId}' not found`);
      }
      res.json(job);
    } catch (err) {
      next(err);
    }
  });

  router.post("/:jobId/cancel", async (req, res, next) => {
    try {
      const { jobId } = req.params;
      const job = await jobQueue.getJob(jobId);
      if (!job || !hasPermission(req.adminSession,"*") && job.created_by !== req.adminSession.subject) throw new NotFoundError("Background job not found");
      const cancelled = await jobQueue.cancel(jobId);
      if (!cancelled) {
        throw new NotFoundError(`Background job '${jobId}' not found`);
      }
      res.json({
        success: true,
        message: `Job '${jobId}' has been cancelled`,
        job: cancelled,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/enqueue", async (req, res, next) => {
    try {
      const { type, payload } = req.body || {};
      if (!type || typeof type !== "string") {
        throw new ValidationError("Job 'type' is required");
      }
      if (!hasPermission(req.adminSession,"*") && !["certificates_generate","passes_generate","event_update_email"].includes(type)) throw new ValidationError("This job type is not available to your account.");
      if (!jobQueue.hasHandler(type)) {
        throw new ValidationError(`Unknown job type '${type}'`);
      }

      const job = await jobQueue.enqueue(type, payload || {});
      res.status(202).json({
        job_id: job.id,
        status: job.status,
        type: job.type,
        message: `Job '${type}' queued successfully`,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = {
  createJobRouter,
};
