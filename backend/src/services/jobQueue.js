const {runAuditedMutation} = require("./adminAudit");
const crypto = require('crypto');
const { adminEvents } = require('./adminEvents');
const { writeDiagnostic, errorDiagnostic } = require('./diagnosticLog');
const {
  createBackgroundJob, getBackgroundJob, updateBackgroundJob, listBackgroundJobs,
  cancelBackgroundJob, claimBackgroundJob, heartbeatBackgroundJob, recoverInterruptedJobs,
} = require('../db/jobRepository');

class DurableJobQueue {
  constructor({ repository, concurrency = 2, leaseSeconds = 60, heartbeatMs = 10000, pollMs = 30000, logger = console } = {}) {
    this.repository = repository;
    this.concurrency = Math.max(1, concurrency);
    this.leaseSeconds = leaseSeconds;
    this.heartbeatMs = heartbeatMs;
    this.pollMs = pollMs;
    this.logger = logger;
    this.workerId = crypto.randomUUID();
    this.handlers = new Map();
    this.activeControllers = new Map();
    this.tasks = new Set();
    this.activeCount = 0;
    this.isProcessing = false;
    this.stopped = false;
  }

  registerHandler(type, handlerFn) {
    if (typeof handlerFn !== 'function') throw new Error(`Handler for job type '${type}' must be a function`);
    this.handlers.set(type, handlerFn);
    return this;
  }
  hasHandler(type) { return this.handlers.has(type); }
  publish(job, action = job.status, meta = {}) {
    try {
      adminEvents.publish({ type:'jobs', action, id:job.id,
        data:{id:job.id, type:job.type, status:job.status, progress:job.progress || 0, created_by:job.created_by, ...meta} });
    } catch (error) { writeDiagnostic(this.logger,'error','jobs.notification_failed',{job_id:job.id,...errorDiagnostic(error)}); }
  }

  async start() {
    if (this.timer) return;
    this.stopped = false;
    await this.tick();
    this.timer = setInterval(() => { void this.tick(); }, this.pollMs);
    this.timer.unref?.();
  }
  async tick() {
    if (this.stopped || this.ticking) return;
    this.ticking = true;
    try {
      for (const job of await recoverInterruptedJobs(this.repository)) this.publish(job);
      await this.processNext();
    } catch (error) { writeDiagnostic(this.logger,'error','jobs.poll_failed',errorDiagnostic(error)); }
    finally { this.ticking = false; }
  }
  async stop() {
    this.stopped = true;
    clearInterval(this.timer); this.timer = null;
    for (const controller of this.activeControllers.values()) controller.abort();
    // The runtime has an outer shutdown deadline for handlers/providers that ignore abort.
    while (this.isProcessing) await new Promise(resolve => setTimeout(resolve, 5));
    await Promise.allSettled([...this.tasks]);
  }

  async enqueue(type, payload = {}) {
    if (!this.hasHandler(type)) throw new Error(`No handler registered for job type: ${type}`);
    const job = await runAuditedMutation(this.repository, "enqueueJob", [type], () => createBackgroundJob(this.repository, {type, payload, status:'queued'}));
    this.publish(job, 'queued', {created_at:job.created_at});
    setImmediate(() => { void this.processNext(); });
    return job;
  }

  async processNext() {
    // Reserve claims serially within a worker, even when many requests enqueue at once.
    if (this.stopped || this.isProcessing) return;
    this.isProcessing = true;
    try {
      while (!this.stopped && this.activeCount < this.concurrency) {
        const job = await claimBackgroundJob(this.repository, this.workerId, [...this.handlers.keys()], this.leaseSeconds);
        if (!job) break;
        this.activeCount++;
        const task = this.run(job);
        this.tasks.add(task);
        void task.finally(() => { this.tasks.delete(task); setImmediate(() => { void this.processNext(); }); });
      }
    } catch (error) { writeDiagnostic(this.logger,'error','jobs.claim_failed',errorDiagnostic(error)); }
    finally { this.isProcessing = false; }
  }

  async run(job) {
    const controller = new AbortController();
    this.activeControllers.set(job.id, controller);
    this.publish(job, 'started');
    let heartbeatRunning = false;
    const heartbeat = async () => {
      if (heartbeatRunning || controller.signal.aborted) return;
      heartbeatRunning = true;
      try {
        if (!await heartbeatBackgroundJob(this.repository,job.id,this.workerId,this.leaseSeconds)) controller.abort();
      } catch { controller.abort(); }
      finally { heartbeatRunning = false; }
    };
    const timer = setInterval(() => { void heartbeat(); }, this.heartbeatMs);
    timer.unref?.();
    const updateProgress = async (percent, meta = {}) => {
      controller.signal.throwIfAborted();
      const updated = await updateBackgroundJob(this.repository,job.id,{progress:percent},this.workerId);
      if (!updated) { controller.abort(); controller.signal.throwIfAborted(); }
      this.publish(updated,'progress',meta);
    };
    try {
      const result = await this.handlers.get(job.type)(job,{updateProgress,signal:controller.signal});
      if (controller.signal.aborted) throw new Error('Worker interrupted');
      const completed = await updateBackgroundJob(this.repository,job.id,{status:'completed',progress:100,result:result || {}},this.workerId);
      if (completed) this.publish(completed,'completed',{result:completed.result});
    } catch (error) {
      try {
        const failed = await updateBackgroundJob(this.repository,job.id,{
          status:'failed', errorMessage:controller.signal.aborted
            ? 'Worker interrupted. Review delivery results before starting a new job; some items may already have been sent.'
            : 'This job could not finish. Review its delivery results before retrying.',
        },this.workerId);
        if (failed) this.publish(failed);
        writeDiagnostic(this.logger,'error','jobs.execution_failed',{job_id:job.id,...errorDiagnostic(error)});
      } catch (recordError) { writeDiagnostic(this.logger,'error','jobs.result_failed',{job_id:job.id,...errorDiagnostic(recordError)}); }
    } finally {
      clearInterval(timer);
      this.activeControllers.delete(job.id);
      this.activeCount--;
    }
  }

  async cancel(jobId) {
    const job = await runAuditedMutation(this.repository,"cancelJob",[jobId],()=>cancelBackgroundJob(this.repository,jobId));
    if (job?.status === 'cancelled') {
      this.activeControllers.get(jobId)?.abort();
      this.publish(job);
    }
    return job;
  }
  async getJob(jobId) { return getBackgroundJob(this.repository,jobId); }
  async listJobs(opts) { return listBackgroundJobs(this.repository,opts); }
}

let defaultQueue = null;
function getJobQueue({repository,concurrency = 2,logger} = {}) {
  if (!defaultQueue || (repository && defaultQueue.repository !== repository)) defaultQueue = new DurableJobQueue({repository,concurrency,logger});
  return defaultQueue;
}
module.exports = {DurableJobQueue,getJobQueue};
