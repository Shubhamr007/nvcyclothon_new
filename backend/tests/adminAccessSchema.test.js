const {initAdminAccessSchema}=require('../src/db/adminAccessSchema');
it('serializes the additive migration and preserves accounts, credentials and content',async()=>{
 const client={query:vi.fn(async sql=>({rows:sql.startsWith('SELECT to_regclass')?[{name:'background_jobs'}]:[]})),release:vi.fn()};
 await initAdminAccessSchema({pool:{connect:async()=>client}},{adminUsername:'existing-admin'});
 const calls=client.query.mock.calls.map(([sql])=>sql);
 expect(calls[0]).toBe('BEGIN');expect(calls[1]).toContain('pg_advisory_xact_lock');expect(calls.at(-1)).toBe('COMMIT');
 expect(calls.join('\n')).not.toMatch(/DROP|TRUNCATE|UPDATE admin_users SET|INSERT INTO admin_users/);
 expect(calls.some(sql=>sql.includes('ADD COLUMN IF NOT EXISTS role'))).toBe(true);
 expect(calls.some(sql=>sql.includes('ADD COLUMN IF NOT EXISTS created_by'))).toBe(true);
 expect(client.query.mock.calls.find(([sql])=>sql.includes('SET username=$1'))[1]).toEqual(['existing-admin']);expect(client.release).toHaveBeenCalledOnce();
});
it('rolls back a failed identity migration and releases its connection',async()=>{
 const client={query:vi.fn(async sql=>{if(sql.startsWith('ALTER TABLE admin_users'))throw new Error('DDL failed');return {rows:[]};}),release:vi.fn()};
 await expect(initAdminAccessSchema({pool:{connect:async()=>client}},{adminUsername:'admin'})).rejects.toThrow('DDL failed');
 expect(client.query.mock.calls.map(([sql])=>sql)).toContain('ROLLBACK');expect(client.release).toHaveBeenCalledOnce();
});
it('maps frontend sections to server-issued permissions without granting a Viewer writes',async()=>{
 const {permissionsFor}=require('../src/services/adminPermissions');const {can,canOpenTab}=await import('../../client/src/features/admin/permissions.js');
 const viewer={permissions:permissionsFor('viewer')};expect(canOpenTab(viewer,'finance')).toBe(true);expect(canOpenTab(viewer,'riders')).toBe(false);expect(can(viewer,'finance.write')).toBe(false);
 expect(canOpenTab({permissions:permissionsFor('owner')},'access')).toBe(true);expect(permissionsFor('__proto__')).toEqual([]);
});
