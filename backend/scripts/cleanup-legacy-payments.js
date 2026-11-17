const {loadConfig}=require('../src/config');
const {Pool}=require('pg');
const {cleanupLegacyPaymentColumns}=require('../src/db/legacyPaymentCleanup');
async function main(){
  const args=process.argv.slice(2);
  if(args.some(argument=>argument!=='--apply'))throw new Error('Usage: npm run db:cleanup:legacy-payments -- [--apply]');
  // Require an explicit connection. Never silently fall back to another database/port.
  if(!process.env.DATABASE_URL)throw new Error('DATABASE_URL must be explicitly configured for this command');
  const config=loadConfig();
  if(config.dbBackend!=='postgres')throw new Error('This command requires DB_BACKEND=postgres');
  const pool=new Pool({connectionString:config.databaseUrl,max:1,connectionTimeoutMillis:5000,
    ...(config.databaseSsl?{ssl:{rejectUnauthorized:config.databaseSslRejectUnauthorized!==false}}:{})});
  try{
    const identity=(await pool.query('SELECT current_database() AS database, current_user AS username')).rows[0];
    const target=new URL(config.databaseUrl);
    console.log(JSON.stringify({database:identity.database,username:identity.username,host:target.hostname,port:target.port || '5432'}));
    const result=await cleanupLegacyPaymentColumns(pool,{apply:args.includes('--apply')});
    console.log(JSON.stringify(result,null,2));
    console.log(!result.tables.length ? 'No legacy provider columns or defaults found; no cleanup needed.' : result.mode==='report-only' ? 'Report only: no data or schema changed. Review the target and columns before using --apply.' : 'Cleanup committed. Any populated legacy fields were retained in public.legacy_payment_archive.');
  }finally{await pool.end();}
}
if(require.main===module)main().catch(error=>{
  console.error('Legacy payment cleanup failed. Transaction was not applied:',error.code || error.message);
  process.exitCode=1;
});
