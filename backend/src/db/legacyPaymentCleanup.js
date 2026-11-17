// Explicit, operator-run migration only. Never called during application startup.
const crypto = require('crypto');
const legacyColumn = name => /^(?:razorpay|razor_pay)(?:_|$)/i.test(name);
const quote = name => `"${String(name).replaceAll('"', '""')}"`;
const PAYMENT_TABLES = new Set(['cyclothon_registrations','partner_applications','vendor_applications','orders','partner_payments']);

async function inventory(client) {
  const {rows}=await client.query(`SELECT c.relname AS table_name, a.attname AS column_name, pg_get_expr(d.adbin,d.adrelid) AS column_default
    FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid=a.attrelid
    JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
    WHERE n.nspname='public' AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped
    ORDER BY c.relname,a.attnum`);
  const tables=new Map();
  for(const row of rows) {
    const obsoleteColumn=legacyColumn(row.column_name);
    const obsoleteDefault=['payment_provider','payment_gateway'].includes(row.column_name) && /razor_?pay/i.test(row.column_default || '');
    if(!obsoleteColumn&&!obsoleteDefault)continue;
    if(!tables.has(row.table_name))tables.set(row.table_name,{table:row.table_name,columns:[],defaults:[]});
    if(obsoleteColumn)tables.get(row.table_name).columns.push(row.column_name);
    if(obsoleteDefault)tables.get(row.table_name).defaults.push(row.column_name);
  }
  return [...tables.values()];
}
const populated = columns => columns.map(column=>`(${quote(column)} IS NOT NULL AND ${quote(column)}::text <> '')`).join(' OR ');
async function cleanupLegacyPaymentColumns(pool,{apply=false}={}) {
  const client=await pool.connect();
  try {
    await client.query(apply?'BEGIN':'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await client.query("SET LOCAL lock_timeout='5s'");
    await client.query("SET LOCAL statement_timeout='30s'");
    if(apply) await client.query('SELECT pg_advisory_xact_lock(20261018)');
    let tables=await inventory(client);
    if(apply && tables.length) {
      for(const {table} of tables) if(!PAYMENT_TABLES.has(table)) throw new Error(`Review required: legacy columns found in unsupported table ${table}`);
      await client.query(`LOCK TABLE ${tables.map(({table})=>`public.${quote(table)}`).join(', ')} IN ACCESS EXCLUSIVE MODE`);
      tables=await inventory(client);
      for(const {table,columns} of tables) {
        if(!PAYMENT_TABLES.has(table)) throw new Error(`Review required: unsupported table ${table}`);
        if(!columns.length)continue;
        const qualified=`public.${quote(table)}`;
        const pk=await client.query(`SELECT a.attname FROM pg_index i
          JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=ANY(i.indkey)
          WHERE i.indrelid=$1::regclass AND i.indisprimary AND i.indnatts=1`,[qualified]);
        if(pk.rows[0]?.attname!=='id') throw new Error(`Review required: ${table} must have its normal id primary key before archiving`);
        const mixed=await client.query(`SELECT c.conname FROM pg_constraint c JOIN pg_attribute a
          ON a.attrelid=c.conrelid AND a.attnum=ANY(c.conkey)
          WHERE c.conrelid=$1::regclass GROUP BY c.oid,c.conname
          HAVING bool_or(a.attname=ANY($2::text[])) AND bool_or(NOT(a.attname=ANY($2::text[])))`,[qualified,columns]);
        if(mixed.rows.length) throw new Error(`Review required: ${table} has a constraint combining legacy and active columns`);
      }
      if(tables.some(item=>item.columns.length)) await client.query(`CREATE TABLE IF NOT EXISTS public.legacy_payment_archive (
        archive_id BIGSERIAL PRIMARY KEY, migration_id UUID NOT NULL,
        source_table TEXT NOT NULL, source_id TEXT NOT NULL,
        legacy_fields JSONB NOT NULL, archived_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`);
    }
    const migrationId=crypto.randomUUID();
    const report=[];
    for(const {table,columns,defaults} of tables) {
      const qualified=`public.${quote(table)}`;
      const counts=columns.length ? await client.query(`SELECT COUNT(*)::int AS rows_with_legacy_data FROM ${qualified} WHERE ${populated(columns)}`) : {rows:[{rows_with_legacy_data:0}]};
      let archivedRows=0;
      if(apply && columns.length) {
        const values=columns.map((column,index)=>`$${index+3}::text,t.${quote(column)}`).join(',');
        const archived=await client.query(`INSERT INTO public.legacy_payment_archive (migration_id,source_table,source_id,legacy_fields)
          SELECT $1::uuid,$2::text,t.id::text,jsonb_strip_nulls(jsonb_build_object(${values}))
          FROM ${qualified} t WHERE ${populated(columns)}`,[migrationId,table,...columns]);
        archivedRows=archived.rowCount;
        await client.query(`ALTER TABLE ${qualified} ${columns.map(column=>`DROP COLUMN ${quote(column)} RESTRICT`).join(', ')}`);
      }
      if(apply) for(const column of defaults) await client.query(`ALTER TABLE ${qualified} ALTER COLUMN ${quote(column)} SET DEFAULT '${column==='payment_gateway'?'CASHFREE':'cashfree'}'`);
      report.push({table,columns,...(defaults.length?{legacy_provider_defaults:defaults}:{}),rows_with_legacy_data:counts.rows[0].rows_with_legacy_data,...(apply?{archived_rows:archivedRows}:{})});
    }
    await client.query('COMMIT');
    return {mode:apply?'applied':'report-only',tables:report};
  } catch(error) {
    await client.query('ROLLBACK').catch(()=>{});
    throw error;
  } finally {client.release();}
}
module.exports={cleanupLegacyPaymentColumns,legacyColumn};
