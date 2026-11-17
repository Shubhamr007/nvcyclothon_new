const {DurableJobQueue} = require('../src/services/jobQueue');
const {createBackgroundJob,claimBackgroundJob,updateBackgroundJob,recoverInterruptedJobs} = require('../src/db/jobRepository');
const fixture = () => ({tables:{background_jobs:[]}});
const quiet = {error(){},info(){}};
const deferred = () => { let resolve; const promise = new Promise(r=>resolve=r); return {promise,resolve}; };
const settle = async (queues) => { for (let i=0;i<50;i++) { await new Promise(r=>setTimeout(r,2)); await new Promise(r=>setImmediate(r)); if(queues.every(q=>!q.isProcessing&&!q.activeCount&&!q.tasks.size)) return; } throw new Error('queue did not settle'); };

describe('durable job ownership and recovery',()=>{
 it('two workers and concurrent claim loops execute each job once, oldest first',async()=>{
  const repository=fixture();const calls=[];
  for(let i=0;i<8;i++) await createBackgroundJob(repository,{id:`job-${i}`,type:'noop'});
  const queues=[0,1].map(()=>new DurableJobQueue({repository,concurrency:2,logger:quiet}));
  for(const queue of queues) queue.registerHandler('noop',async job=>{calls.push(job.id);await new Promise(r=>setTimeout(r,2));});
  await Promise.all(Array.from({length:20},(_,i)=>queues[i%2].processNext()));await settle(queues);
  expect(calls).toHaveLength(8);expect(new Set(calls).size).toBe(8);expect(calls.slice(0,2)).toEqual(['job-0','job-1']);
  expect(repository.tables.background_jobs.every(j=>j.status==='completed')).toBe(true);
 });
 it('never exceeds local concurrency while claims are asynchronous',async()=>{
  const repository=fixture();const gate=deferred();let active=0,max=0;
  for(let i=0;i<10;i++)await createBackgroundJob(repository,{type:'noop'});
  const queue=new DurableJobQueue({repository,concurrency:2,logger:quiet});
  queue.registerHandler('noop',async()=>{active++;max=Math.max(max,active);await gate.promise;active--;});
  await Promise.all(Array.from({length:20},()=>queue.processNext()));expect(max).toBe(2);
  gate.resolve();await settle([queue]);expect(max).toBe(2);
 });
 it('remote cancellation cannot be overwritten by completion, even if handler ignores abort',async()=>{
  const repository=fixture();const gate=deferred();const job=await createBackgroundJob(repository,{type:'noop'});
  const first=new DurableJobQueue({repository,logger:quiet});const second=new DurableJobQueue({repository,logger:quiet});
  first.registerHandler('noop',async()=>{await gate.promise;return {sent:1};});await first.processNext();
  await second.cancel(job.id);gate.resolve();await settle([first]);expect((await first.getJob(job.id)).status).toBe('cancelled');
 });
 it('progress after remote cancellation aborts further work',async()=>{
  const repository=fixture();const gate=deferred();let continued=false;
  const job=await createBackgroundJob(repository,{type:'noop'});const queue=new DurableJobQueue({repository,logger:quiet});
  queue.registerHandler('noop',async(_job,{updateProgress})=>{await gate.promise;await updateProgress(50);continued=true;});
  await queue.processNext();await new DurableJobQueue({repository}).cancel(job.id);gate.resolve();await settle([queue]);expect(continued).toBe(false);
 });
 it('startup resumes queued jobs but fails interrupted work without replaying emails',async()=>{
  const repository=fixture();await createBackgroundJob(repository,{id:'stale',type:'noop',status:'processing'});
  await createBackgroundJob(repository,{id:'queued',type:'noop'});const calls=[];
  const queue=new DurableJobQueue({repository,logger:quiet});queue.registerHandler('noop',async job=>calls.push(job.id));
  await queue.start();await settle([queue]);await queue.stop();expect(calls).toEqual(['queued']);
  expect((await queue.getJob('stale')).status).toBe('failed');expect((await queue.getJob('stale')).error_message).toMatch(/some items may already/);
 });
 it('lease expiry prevents late progress/completion; live owners are not recovered',async()=>{
  const repository=fixture();const job=await createBackgroundJob(repository,{type:'noop'});
  await claimBackgroundJob(repository,'owner',['noop']);expect(await recoverInterruptedJobs(repository)).toHaveLength(0);
  repository.tables.background_jobs[0].lease_expires_at=new Date(0).toISOString();
  expect(await updateBackgroundJob(repository,job.id,{status:'completed'},'owner')).toBeNull();
  expect(await recoverInterruptedJobs(repository)).toHaveLength(1);
 });
 it('cancelling completed work does not change terminal state',async()=>{
  const repository=fixture();const job=await createBackgroundJob(repository,{type:'noop',status:'completed'});
  const queue=new DurableJobQueue({repository});expect((await queue.cancel(job.id)).status).toBe('completed');
 });
});
