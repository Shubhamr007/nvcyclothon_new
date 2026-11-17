const {requestContext} = require("../services/adminAudit");
const crypto = require("crypto");

/**
 * Durable Background Jobs Database Repository.
 * Supports both PostgreSQL pool and in-memory mock repository for tests.
 */

async function initBackgroundJobsTable(repository) {
  if (repository.pool && typeof repository.pool.query === "function") {
    await repository.pool.query(`
      CREATE TABLE IF NOT EXISTS background_jobs (
        id VARCHAR(64) PRIMARY KEY,
        type VARCHAR(64) NOT NULL,
        status VARCHAR(32) NOT NULL DEFAULT 'queued',
        progress INTEGER NOT NULL DEFAULT 0,
        payload JSONB NOT NULL DEFAULT '{}'::jsonb,
        result JSONB DEFAULT NULL,
        error_message TEXT DEFAULT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        completed_at TIMESTAMPTZ DEFAULT NULL
      );

      ALTER TABLE background_jobs ADD COLUMN IF NOT EXISTS created_by VARCHAR(120);
      ALTER TABLE background_jobs ADD COLUMN IF NOT EXISTS worker_id VARCHAR(64);
      ALTER TABLE background_jobs ADD COLUMN IF NOT EXISTS lease_expires_at TIMESTAMPTZ;

      CREATE INDEX IF NOT EXISTS idx_background_jobs_status
        ON background_jobs (status, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_background_jobs_type
        ON background_jobs (type, created_at DESC);
    `);
  }

  if (repository.tables && !repository.tables.background_jobs) {
    repository.tables.background_jobs = [];
  }
}

async function createBackgroundJob(repository, { id, type, payload = {}, status = "queued" }) {
  const jobId = id || `job_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
  const now = new Date().toISOString();
  const createdBy = requestContext.getStore()?.actor || null;

  if (repository.pool && typeof repository.pool.query === "function") {
    const { rows } = await repository.pool.query(
      `INSERT INTO background_jobs (id, type, status, progress, payload, created_at, updated_at, created_by)
       VALUES ($1, $2, $3, 0, $4::jsonb, NOW(), NOW(), $5)
       RETURNING *`,
      [jobId, type, status, JSON.stringify(payload), createdBy]
    );
    return rows[0];
  }

  if (!repository.tables.background_jobs) {
    repository.tables.background_jobs = [];
  }

  const job = {
    id: jobId,
    type,
    status,
    progress: 0,
    payload: { ...payload },
    created_by: createdBy,
    result: null,
    error_message: null,
    created_at: now,
    updated_at: now,
    completed_at: null,
  };
  repository.tables.background_jobs.unshift(job);
  return { ...job };
}

async function getBackgroundJob(repository, id) {
  if (!id) return null;

  if (repository.pool && typeof repository.pool.query === "function") {
    const { rows } = await repository.pool.query(
      "SELECT * FROM background_jobs WHERE id = $1 LIMIT 1",
      [id]
    );
    return rows[0] || null;
  }

  if (!repository.tables?.background_jobs) return null;
  const found = repository.tables.background_jobs.find((j) => j.id === id);
  return found ? { ...found } : null;
}

async function updateBackgroundJob(repository, id, { status, progress, result, errorMessage }, workerId = null) {
  if (!id) return null;
  const now = new Date().toISOString();
  const isTerminal = ["completed", "failed", "cancelled"].includes(status);

  if (repository.pool && typeof repository.pool.query === "function") {
    const fields = ["updated_at = NOW()"];
    const values = [id];
    let idx = 2;

    if (status !== undefined) {
      fields.push(`status = $${idx++}`);
      values.push(status);
    }
    if (progress !== undefined) {
      fields.push(`progress = $${idx++}`);
      values.push(Math.max(0, Math.min(100, Math.round(progress))));
    }
    if (result !== undefined) {
      fields.push(`result = $${idx++}::jsonb`);
      values.push(result === null ? null : JSON.stringify(result));
    }
    if (errorMessage !== undefined) {
      fields.push(`error_message = $${idx++}`);
      values.push(errorMessage);
    }
    if (isTerminal) {
      fields.push("completed_at = NOW()");
    }

    const guard = workerId ? ` AND status = 'processing' AND worker_id = $${idx} AND lease_expires_at > NOW()` : "";
    if (workerId) values.push(workerId);
    const { rows } = await repository.pool.query(
      `UPDATE background_jobs SET ${fields.join(", ")} WHERE id = $1${guard} RETURNING *`,
      values
    );
    return rows[0] || null;
  }

  if (!repository.tables?.background_jobs) return null;
  const idx = repository.tables.background_jobs.findIndex((j) => j.id === id);
  if (idx === -1) return null;

  const job = repository.tables.background_jobs[idx];
  if (workerId && (job.status !== 'processing' || job.worker_id !== workerId || new Date(job.lease_expires_at).getTime() <= Date.now())) return null;
  if (status !== undefined) job.status = status;
  if (progress !== undefined) {
    job.progress = Math.max(0, Math.min(100, Math.round(progress)));
  }
  if (result !== undefined) job.result = result;
  if (errorMessage !== undefined) job.error_message = errorMessage;
  job.updated_at = now;
  if (isTerminal && !job.completed_at) job.completed_at = now;

  repository.tables.background_jobs[idx] = { ...job };
  return { ...job };
}

async function listBackgroundJobs(repository, { limit = 50, type, status, summary = false, owner } = {}) {
  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 50));

  if (repository.pool && typeof repository.pool.query === "function") {
    const where = [];
    const values = [];
    let idx = 1;

    if (owner) { where.push(`created_by = $${idx++}`); values.push(owner); }
    if (type) {
      where.push(`type = $${idx++}`);
      values.push(type);
    }
    if (status === 'active') where.push("status IN ('queued', 'processing')");
    else if (status) {
      where.push(`status = $${idx++}`);
      values.push(status);
    }

    values.push(safeLimit);
    const whereClause = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const { rows } = await repository.pool.query(
      `SELECT ${summary ? "id, type, status, progress, created_by, LEFT(error_message, 240) AS error_message, created_at, updated_at, completed_at" : '*'}
       FROM background_jobs ${whereClause} ORDER BY created_at DESC LIMIT $${idx}`,
      values
    );
    return rows;
  }

  if (!repository.tables?.background_jobs) return [];
  let list = [...repository.tables.background_jobs];
  if (owner) list = list.filter(j => j.created_by === owner);
  if (type) list = list.filter((j) => j.type === type);
  if (status === 'active') list = list.filter((j) => ['queued', 'processing'].includes(j.status));
  else if (status) list = list.filter((j) => j.status === status);

  list.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  return list.slice(0, safeLimit).map((j) => summary ? {
    id: j.id, type: j.type, status: j.status, progress: j.progress, created_by: j.created_by,
    error_message: j.error_message?.slice(0, 240), created_at: j.created_at,
    updated_at: j.updated_at, completed_at: j.completed_at,
  } : { ...j });
}

async function claimBackgroundJob(repository, workerId, types, leaseSeconds = 60) {
  if (!types.length) return null;
  if (repository.pool) {
    const { rows } = await repository.pool.query(`
      WITH next_job AS (
        SELECT id FROM background_jobs
        WHERE status = 'queued' AND type = ANY($2::varchar[])
        ORDER BY created_at ASC, id ASC FOR UPDATE SKIP LOCKED LIMIT 1
      )
      UPDATE background_jobs AS job SET status = 'processing', worker_id = $1,
        lease_expires_at = NOW() + ($3 * INTERVAL '1 second'), updated_at = NOW()
      FROM next_job WHERE job.id = next_job.id RETURNING job.*`, [workerId, types, leaseSeconds]);
    return rows[0] || null;
  }
  // No await between selecting and mutating: the in-memory adapter is atomic too.
  const job = (repository.tables.background_jobs || []).filter(j => j.status === 'queued' && types.includes(j.type))
    .sort((a,b) => new Date(a.created_at)-new Date(b.created_at) || a.id.localeCompare(b.id))[0];
  if (!job) return null;
  Object.assign(job, { status:'processing', worker_id:workerId,
    lease_expires_at:new Date(Date.now()+leaseSeconds*1000).toISOString(), updated_at:new Date().toISOString() });
  return { ...job };
}

async function heartbeatBackgroundJob(repository, id, workerId, leaseSeconds = 60) {
  if (repository.pool) {
    const { rowCount } = await repository.pool.query(`UPDATE background_jobs
      SET lease_expires_at = NOW() + ($3 * INTERVAL '1 second')
      WHERE id = $1 AND worker_id = $2 AND status = 'processing' AND lease_expires_at > NOW()`, [id,workerId,leaseSeconds]);
    return rowCount > 0;
  }
  const job = repository.tables.background_jobs?.find(j => j.id === id);
  if (!job || job.status !== 'processing' || job.worker_id !== workerId || new Date(job.lease_expires_at).getTime() <= Date.now()) return false;
  job.lease_expires_at = new Date(Date.now()+leaseSeconds*1000).toISOString();
  return true;
}

async function recoverInterruptedJobs(repository) {
  const message = 'Worker interrupted. Review delivery results before starting a new job; some items may already have been sent.';
  // Never automatically replay mail after an ambiguous crash: SMTP has no exactly-once guarantee.
  if (repository.pool) {
    const { rows } = await repository.pool.query(`UPDATE background_jobs SET status = 'failed',
      error_message = $1, updated_at = NOW(), completed_at = NOW()
      WHERE status = 'processing' AND (lease_expires_at IS NULL OR lease_expires_at <= NOW())
      RETURNING id, type, status`, [message]);
    return rows;
  }
  const rows = [];
  for (const job of repository.tables.background_jobs || []) {
    if (job.status === 'processing' && (!job.lease_expires_at || new Date(job.lease_expires_at).getTime() <= Date.now())) {
      Object.assign(job, {status:'failed', error_message:message, completed_at:new Date().toISOString(), updated_at:new Date().toISOString()});
      rows.push({ ...job });
    }
  }
  return rows;
}

async function cancelBackgroundJob(repository, id) {
  if (repository.pool) {
    const { rows } = await repository.pool.query(`UPDATE background_jobs SET status = 'cancelled',
      error_message = 'Cancelled by administrator; items already sent cannot be recalled.',
      completed_at = NOW(), updated_at = NOW()
      WHERE id = $1 AND status IN ('queued', 'processing') RETURNING *`, [id]);
    return rows[0] || getBackgroundJob(repository, id);
  }
  const job = repository.tables.background_jobs?.find(j => j.id === id);
  if (!job) return null;
  if (['queued','processing'].includes(job.status)) Object.assign(job, {status:'cancelled', completed_at:new Date().toISOString(), updated_at:new Date().toISOString(), error_message:'Cancelled by administrator; items already sent cannot be recalled.'});
  return { ...job };
}

function attachJobMethods(repository) {
  repository.initBackgroundJobsTable = () => initBackgroundJobsTable(repository);
  repository.createBackgroundJob = (data) => createBackgroundJob(repository, data);
  repository.getBackgroundJob = (id) => getBackgroundJob(repository, id);
  repository.updateBackgroundJob = (id, data) => updateBackgroundJob(repository, id, data);
  repository.listBackgroundJobs = (opts) => listBackgroundJobs(repository, opts);
  repository.cancelBackgroundJob = (id) => cancelBackgroundJob(repository, id);
  return repository;
}

module.exports = {
  initBackgroundJobsTable,
  createBackgroundJob,
  getBackgroundJob,
  updateBackgroundJob,
  listBackgroundJobs,
  cancelBackgroundJob,
  attachJobMethods,
  claimBackgroundJob, heartbeatBackgroundJob, recoverInterruptedJobs,
};
