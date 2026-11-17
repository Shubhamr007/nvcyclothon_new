const request=require('supertest');
const {buildApplication}=require('../src/bootstrap');
const {permissionsFor,canReceiveAdminEvent}=require('../src/services/adminPermissions');
let runtime,owner;const tokens={};
const password='strong-test-password-2026';
async function login(username,secret=password){const response=await request(runtime.app).post('/api/admin/session').send({username,admin_key:secret}).expect(200);return response.body;}
beforeAll(async()=>{
 runtime=await buildApplication({env:{NODE_ENV:'test',ENVIRONMENT:'test',DB_BACKEND:'mock',ADMIN_API_KEY:password,CASHFREE_ENABLED:'false',EMAIL_ENABLED:'false'},logger:{info(){},log(){},error(){}}});
 owner=(await login('admin')).access_token;
 for(const role of ['finance','operations','content','viewer']) {
  await request(runtime.app).post('/api/admin/accounts').set('Authorization',`Bearer ${owner}`).send({username:`test-${role}`,password,role}).expect(201);
  tokens[role]=(await login(`test-${role}`)).access_token;
 }
},20000);
afterAll(async()=>runtime.close());
beforeEach(()=>runtime.resetRateLimits());
const get=(path,token)=>request(runtime.app).get(`/api/admin${path}`).set('Authorization',`Bearer ${token}`);

describe('named accounts and API authorization',()=>{
 it('keeps the configured administrator login usable without a username',async()=>{
  const response=await request(runtime.app).post('/api/admin/session').send({admin_key:password}).expect(200);
  expect(response.body.user).toMatchObject({username:'admin',role:'owner',permissions:['*']});
 });
 it('lets each role reach its own section while denying unrelated records',async()=>{
  for(const role of Object.keys(tokens))await get('/analytics',tokens[role]).expect(200);
  await get('/finance/summary',tokens.finance).expect(200);await get('/registrations',tokens.finance).expect(403);
  await get('/registrations',tokens.operations).expect(200);await get('/finance/summary',tokens.operations).expect(403);
  const content=await get('/settings',tokens.content).expect(200);expect(content.body).not.toHaveProperty('event_budget');
  await get('/registrations',tokens.content).expect(403);await get('/finance/summary',tokens.viewer).expect(200);
  await get('/registrations',tokens.viewer).expect(403);
 });
 it('blocks management, exports, AI and generic jobs when permission is missing',async()=>{
  for(const role of Object.keys(tokens)) {
   await get('/accounts',tokens[role]).expect(403);await get('/audit-log',tokens[role]).expect(403);
   await get('/ai/conversations',tokens[role]).expect(403);
  }
  await get('/finance/export-excel',tokens.viewer).expect(403);
  await get('/volunteers/template',tokens.content).expect(403);
  await request(runtime.app).post('/api/admin/jobs/enqueue').set('Authorization',`Bearer ${tokens.viewer}`).send({type:'event_update_email',payload:{}}).expect(403);
 });
 it('denies hidden write paths and finance fields in general settings',async()=>{
  await request(runtime.app).put('/api/admin/finance/budget').set('Authorization',`Bearer ${tokens.viewer}`).send({}).expect(403);
  await request(runtime.app).post('/api/admin/bulk-delete').set('Authorization',`Bearer ${tokens.content}`).send({entity:'registration',ids:[1]}).expect(403);
  await request(runtime.app).patch('/api/admin/settings').set('Authorization',`Bearer ${tokens.content}`).send({early_bird_limit:1}).expect(403);
  await request(runtime.app).patch('/api/admin/settings').set('Authorization',`Bearer ${tokens.content}`).send({event_date:'2026-11-23'}).expect(403);
  const changed=await request(runtime.app).patch('/api/admin/settings').set('Authorization',`Bearer ${tokens.content}`).send({edition_label:'Approved website edition'}).expect(200);
  expect(changed.body).not.toHaveProperty('event_budget');
  await request(runtime.app).post('/api/products').set('Authorization',`Bearer ${tokens.content}`).send({}).expect(403);
  await request(runtime.app).get('/api/uploads').set('Authorization',`Bearer ${tokens.viewer}`).expect(403);
 });
 it('returns neither password hashes nor plaintext credentials in account/history data',async()=>{
  const accounts=await get('/accounts',owner).expect(200);const audit=await get('/audit-log',owner).expect(200);
  expect(accounts.body.items).toHaveLength(5);
  const text=JSON.stringify({accounts:accounts.body,audit:audit.body});
  expect(text).not.toContain(password);expect(text).not.toContain('password_hash');expect(text).not.toContain('$2');
  expect(audit.body.items.some(row=>row.actor==='admin'&&row.action==='createAdminAccount')).toBe(true);
 });
 it('derives authority from the account rather than role claims in a token',async()=>{
  const {verifyAdminToken,issueAdminToken}=require('../src/services/security');
  const original=verifyAdminToken(tokens.viewer,runtime.config);
  const staleRole=issueAdminToken(runtime.config,{sid:original.sid,subject:original.subject,role:'owner',permissions:['*']});
  await get('/accounts',staleRole).expect(403);
  const wrongOwner=issueAdminToken(runtime.config,{sid:original.sid,subject:'admin'});
  await get('/accounts',wrongOwner).expect(401);
 });
 it('prevents removing your own Owner access',async()=>{
  await request(runtime.app).patch('/api/admin/accounts/admin').set('Authorization',`Bearer ${owner}`).send({active:false}).expect(409);
  await request(runtime.app).patch('/api/admin/accounts/admin').set('Authorization',`Bearer ${owner}`).send({role:'viewer'}).expect(409);
 });
 it('disables an account immediately and invalidates its cookie restoration',async()=>{
  await request(runtime.app).post('/api/admin/accounts').set('Authorization',`Bearer ${owner}`).send({username:'disabled-user',password,role:'viewer'}).expect(201);
  const response=await request(runtime.app).post('/api/admin/session').send({username:'disabled-user',admin_key:password}).expect(200);
  await request(runtime.app).patch('/api/admin/accounts/disabled-user').set('Authorization',`Bearer ${owner}`).send({active:false}).expect(200);
  await get('/analytics',response.body.access_token).expect(401);
  await request(runtime.app).post('/api/admin/session/refresh').set('Cookie',response.headers['set-cookie'].map(value=>value.split(';')[0])).send({}).expect(401);
 });
 it('revokes old sessions after a role/password change; subsequent login has current permissions',async()=>{
  await request(runtime.app).post('/api/admin/accounts').set('Authorization',`Bearer ${owner}`).send({username:'changed-user',password,role:'operations'}).expect(201);
  const old=await login('changed-user');
  await request(runtime.app).patch('/api/admin/accounts/changed-user').set('Authorization',`Bearer ${owner}`).send({role:'viewer',password:'replacement-strong-password'}).expect(200);
  await get('/registrations',old.access_token).expect(401);
  await request(runtime.app).post('/api/admin/session').send({username:'changed-user',admin_key:password}).expect(401);
  const next=await login('changed-user','replacement-strong-password');expect(next.user.role).toBe('viewer');
  await get('/registrations',next.access_token).expect(403);await get('/analytics',next.access_token).expect(200);
 });
 it('allows a restricted user to change only their own password and ends all their sessions',async()=>{
  await request(runtime.app).post('/api/admin/accounts').set('Authorization',`Bearer ${owner}`).send({username:'self-service',password,role:'viewer'}).expect(201);
  const original=await login('self-service');
  await request(runtime.app).post('/api/admin/me/password').set('Authorization',`Bearer ${original.access_token}`).send({current_password:'wrong-password',new_password:'new-self-service-password'}).expect(400);
  await get('/analytics',original.access_token).expect(200);
  await request(runtime.app).post('/api/admin/me/password').set('Authorization',`Bearer ${original.access_token}`).send({current_password:password,new_password:'new-self-service-password'}).expect(200);
  await get('/analytics',original.access_token).expect(401);
  expect((await login('self-service','new-self-service-password')).user.role).toBe('viewer');
 });
 it('rejects passwords that would be trimmed or silently truncated by bcrypt',async()=>{
  for(const invalid of [' password-with-spaces ','😀'.repeat(20)]) await request(runtime.app).post('/api/admin/accounts').set('Authorization',`Bearer ${owner}`).send({username:'bad-password',password:invalid,role:'viewer'}).expect(400);
 });
 it('uses named owners for assistant conversation isolation',async()=>{
  await request(runtime.app).post('/api/admin/accounts').set('Authorization',`Bearer ${owner}`).send({username:'second-owner',password,role:'owner'}).expect(201);
  const second=await login('second-owner');
  const conversation=await request(runtime.app).post('/api/admin/ai/conversations').set('Authorization',`Bearer ${owner}`).send({title:'Private owner conversation'}).expect(201);
  await get(`/ai/conversations/${conversation.body.conversation.id}`,second.access_token).expect(404);
 });
 it('scopes job payload/result reads and cancellation to their initiator',async()=>{
  const {requestContext}=require('../src/services/adminAudit');
  const first=await requestContext.run({actor:'test-operations'},()=>runtime.repository.createBackgroundJob({type:'passes_generate',payload:{private:'fixture'}}));
  const other=await requestContext.run({actor:'admin'},()=>runtime.repository.createBackgroundJob({type:'passes_generate',payload:{private:'other'}}));
  await get(`/jobs/${first.id}`,tokens.operations).expect(200);await get(`/jobs/${other.id}`,tokens.operations).expect(404);
  await request(runtime.app).post(`/api/admin/jobs/${other.id}/cancel`).set('Authorization',`Bearer ${tokens.operations}`).expect(404);
  const list=await get('/jobs',tokens.operations).expect(200);expect(list.body.jobs.every(job=>job.created_by==='test-operations')).toBe(true);
  expect(canReceiveAdminEvent({subject:'test-operations',permissions:permissionsFor('operations')},{type:'jobs',data:{created_by:'admin'}})).toBe(false);
  expect(canReceiveAdminEvent({subject:'test-content',permissions:permissionsFor('content')},{type:'registrations'})).toBe(false);
 });
});
