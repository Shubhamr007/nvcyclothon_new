const {MockRepository}=require('../src/db/mockRepository');
const {PostgresRepository}=require('../src/db/postgresRepository');
const {wrapRepositoryForSync}=require('../src/routes/adminSync');
const {requestContext,transactionContext,runAuditedMutation}=require('../src/services/adminAudit');
const {updateAccount}=require('../src/services/adminAccounts');

describe('transactional Admin audit history',()=>{
 it('records the named actor and before/after state without guardian or password details',async()=>{
  const repository=new MockRepository();repository.tables.cyclothon_registrations.push({id:1,status:'pending',payment_status:'paid',email:'private@example.invalid',guardian_email:'guardian@example.invalid'});
  const synced=wrapRepositoryForSync(repository);
  await requestContext.run({actor:'operations-person',role:'operations',requestId:'audit-ref'},()=>synced.updateRegistrationStatus(1,'approved'));
  const entry=repository.tables.admin_audit_events[0];
  expect(entry).toMatchObject({actor:'operations-person',role:'operations',action:'updateRegistrationStatus',before:[{id:1,status:'pending'}],after:{id:1,status:'approved'},requestId:'audit-ref'});
  const text=JSON.stringify(entry);expect(text).not.toContain('private@example');expect(text).not.toContain('guardian@example');
 });
 it('rolls back a mutation when recording the audit event fails',async()=>{
  const repository=new MockRepository();repository.tables.cyclothon_registrations.push({id:1,status:'pending',payment_status:'paid'});
  Object.defineProperty(repository.tables,'admin_audit_events',{value:Object.freeze([]),enumerable:true,writable:true});
  const synced=wrapRepositoryForSync(repository);
  await expect(requestContext.run({actor:'admin',role:'owner'},()=>synced.updateRegistrationStatus(1,'approved'))).rejects.toThrow();
  expect(repository.tables.cyclothon_registrations[0].status).toBe('pending');
 });
 it('does not create a change event for a missing record',async()=>{
  const repository=new MockRepository();
  const result=await requestContext.run({actor:'admin',role:'owner'},()=>wrapRepositoryForSync(repository).updateRegistrationStatus(999,'approved'));
  expect(result).toBeNull();expect(repository.tables.admin_audit_events || []).toEqual([]);
 });
 it('does not record a successful change when validation rejects the mutation',async()=>{
  const repository=new MockRepository();repository.tables.cyclothon_registrations.push({id:1,status:'checked_in'});
  await expect(requestContext.run({actor:'admin',role:'owner'},()=>wrapRepositoryForSync(repository).updateRegistrationStatus(1,'pending'))).rejects.toMatchObject({statusCode:409});
  expect(repository.tables.admin_audit_events || []).toEqual([]);
 });
 it('reuses the same PostgreSQL client for nested mutations and audit append',async()=>{
  const repository=Object.create(PostgresRepository.prototype);repository.auditSnapshot=async()=>({});const calls=[];
  const client={query:vi.fn(async(sql)=>{calls.push(sql);return {rows:[]};}),release:vi.fn()};
  repository.pool={connect:vi.fn(async()=>client)};
  await requestContext.run({actor:'finance-person',role:'finance',requestId:'ref'},()=>runAuditedMutation(repository,'updateEventBudget',[],()=>repository.withTransaction(async(inner)=>{
    expect(inner).toBe(client);expect(repository.pool).toBe(client);await repository.pool.query('UPDATE fixture SET value=1');return {grossRevenue:10};
  })));
  expect(calls[0]).toBe('BEGIN');expect(calls.at(-1)).toBe('COMMIT');
  expect(calls.findIndex(sql=>sql.startsWith('INSERT INTO admin_audit_events'))).toBeGreaterThan(calls.indexOf('UPDATE fixture SET value=1'));
  expect(client.release).toHaveBeenCalledTimes(1);
 });
 it('rolls back the PostgreSQL transaction when audit persistence fails',async()=>{
  const repository=Object.create(PostgresRepository.prototype);repository.auditSnapshot=async()=>({});
  const client={query:vi.fn(async(sql)=>{if(sql.startsWith('INSERT INTO admin_audit_events'))throw new Error('audit storage failed');return {rows:[]};}),release:vi.fn()};
  repository.pool={connect:async()=>client};
  await expect(requestContext.run({actor:'admin',role:'owner'},()=>runAuditedMutation(repository,'updateSiteSettings',[],async()=>({registration_open:false})))).rejects.toThrow('audit storage failed');
  expect(client.query.mock.calls.map(call=>call[0])).toContain('ROLLBACK');expect(client.query.mock.calls.map(call=>call[0])).not.toContain('COMMIT');
 });
 it('keeps the final active owner even if an internal caller tries to remove it',async()=>{
  const repository=new MockRepository();await repository.ensureAdminUser('admin','fixture-password');
  await expect(requestContext.run({actor:'maintenance',role:'owner'},()=>updateAccount(repository,'admin',{active:false},'maintenance'))).rejects.toMatchObject({statusCode:409});
  expect((await repository.getAdminUser('admin')).active).toBe(true);
 });
});
