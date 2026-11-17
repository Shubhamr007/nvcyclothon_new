/** Additive identity/audit migration. Serialized across API workers; never seeds or resets data. */
async function initAdminAccessSchema(repository,config) {
 if(!repository.pool)return;
 const client=await repository.pool.connect();
 try {
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(260014)');
  await client.query("ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS role VARCHAR(30) NOT NULL DEFAULT 'owner'");
  await client.query('ALTER TABLE admin_browser_sessions ADD COLUMN IF NOT EXISTS username VARCHAR(120)');
  await client.query('UPDATE admin_browser_sessions SET username=$1 WHERE username IS NULL',[config.adminUsername]);
  await client.query('CREATE INDEX IF NOT EXISTS idx_admin_browser_sessions_username ON admin_browser_sessions(username)');
  await client.query(`CREATE TABLE IF NOT EXISTS admin_audit_events (
   id UUID PRIMARY KEY, actor VARCHAR(120) NOT NULL, actor_role VARCHAR(30) NOT NULL,
   action VARCHAR(100) NOT NULL, target_ids JSONB NOT NULL DEFAULT '[]',
   before_data JSONB NOT NULL DEFAULT '{}', after_data JSONB NOT NULL DEFAULT '{}',
   request_id VARCHAR(64), created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
  )`);
  await client.query('CREATE INDEX IF NOT EXISTS idx_admin_audit_time ON admin_audit_events(created_at DESC,id DESC)');
  const jobs=await client.query("SELECT to_regclass('public.background_jobs') AS name");
  if(jobs.rows[0]?.name)await client.query('ALTER TABLE background_jobs ADD COLUMN IF NOT EXISTS created_by VARCHAR(120)');
  await client.query('COMMIT');
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
module.exports={initAdminAccessSchema};
