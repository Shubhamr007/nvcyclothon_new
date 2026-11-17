const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const {z} = require('zod');
const {ValidationError,ConflictError,NotFoundError} = require('../errors');
const {ROLE_PERMISSIONS,permissionsFor} = require('./adminPermissions');
const {runAuditedMutation,safeValues,appendAudit,requestContext} = require('./adminAudit');
const username = z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{1,119}$/);
const password = z.string().min(12,'Use at least 12 characters.').max(72,'Use a shorter password.').refine(value=>Buffer.byteLength(value,'utf8')<=72,'Use a shorter password.').refine(value=>value===value.trim(),'Do not start or end the password with spaces.');
const role = z.enum(Object.keys(ROLE_PERMISSIONS));
const createSchema = z.object({username,password,role}).strict();
const updateSchema = z.object({role:role.optional(),active:z.boolean().optional(),password:password.optional()}).strict().refine(v=>Object.keys(v).length>0);
const accountFields='id, username, role, active, created_at, updated_at';
const publicAccount = (user)=>safeValues(user);
function parse(schema,input) {const result=schema.safeParse(input);if(!result.success)throw new ValidationError(result.error.issues[0]?.message || 'Check the account details.');return result.data;}
async function listAccounts(repository) {
 repository=repository.__adminAuditTarget || repository;
 if(repository.pool)return (await repository.pool.query(`SELECT ${accountFields} FROM admin_users ORDER BY username`)).rows;
 return repository.tables.admin_users.map(publicAccount).sort((a,b)=>a.username.localeCompare(b.username));
}
async function createAccount(repository,input) {
 repository=repository.__adminAuditTarget || repository;
 const payload=parse(createSchema,input);const passwordHash=await bcrypt.hash(payload.password,12);
 return runAuditedMutation(repository,'createAdminAccount',[{username:payload.username,role:payload.role}],async()=>{
  if(repository.pool){
   const {rows}=await repository.pool.query(`INSERT INTO admin_users(username,password_hash,role) VALUES($1,$2,$3) ON CONFLICT(username) DO NOTHING RETURNING ${accountFields}`,[payload.username,passwordHash,payload.role]);
   if(!rows.length)throw new ConflictError('That username is already in use.');return rows[0];
  }
  if(await repository.getAdminUser(payload.username))throw new ConflictError('That username is already in use.');
  const user={id:repository.nextId('admin_users'),username:payload.username,role:payload.role,password_hash:passwordHash,active:true,created_at:new Date().toISOString(),updated_at:new Date().toISOString()};
  repository.tables.admin_users.push(user);return publicAccount(user);
 });
}
async function updateAccount(repository,target,input,actor) {
 repository=repository.__adminAuditTarget || repository;
 const name=parse(username,target);const payload=parse(updateSchema,input);
 if(name===actor && (payload.active===false || payload.role && payload.role!=='owner'))throw new ConflictError('You cannot disable or remove Owner access from your own account.');
 const passwordHash=payload.password?await bcrypt.hash(payload.password,12):null;
 return runAuditedMutation(repository,'updateAdminAccount',[name,{role:payload.role,active:payload.active}],async()=>{
  if(repository.pool)await repository.pool.query('SELECT pg_advisory_xact_lock(260012)');
  const existing=await repository.getAdminUser(name);if(!existing)throw new NotFoundError('Administrator account not found.');
  const nextRole=payload.role || existing.role || 'owner';const nextActive=payload.active ?? existing.active;
  if(existing.active && (existing.role || 'owner')==='owner' && (!nextActive || nextRole!=='owner')) {
   const owners=(await listAccounts(repository)).filter(user=>user.active && user.role==='owner');
   if(owners.length<=1)throw new ConflictError('Keep at least one active Owner account.');
  }
  let result;
  if(repository.pool){
   result=(await repository.pool.query(`UPDATE admin_users SET role=$2,active=$3,password_hash=COALESCE($4,password_hash),updated_at=clock_timestamp() WHERE username=$1 RETURNING ${accountFields}`,[name,nextRole,nextActive,passwordHash])).rows[0];
   await repository.pool.query('DELETE FROM admin_browser_sessions WHERE username=$1',[name]);
  } else {
   Object.assign(existing,{role:nextRole,active:nextActive,updated_at:new Date().toISOString()},passwordHash?{password_hash:passwordHash}:{});
   for(const [key,session] of Object.entries(repository.tables.admin_browser_sessions))if(session.username===name)delete repository.tables.admin_browser_sessions[key];
   result=publicAccount(existing);
  }
  return {...result,credentials_reset:Boolean(passwordHash)};
 });
}
async function revokeSessions(repository,name) {
 repository=repository.__adminAuditTarget || repository;
 parse(username,name);
 return runAuditedMutation(repository,'revokeAdminSessions',[name],async()=>{
  if(!await repository.getAdminUser(name))throw new NotFoundError('Administrator account not found.');
  if(repository.pool){const result=await repository.pool.query('DELETE FROM admin_browser_sessions WHERE username=$1',[name]);return {username:name,revoked:result.rowCount};}
  let revoked=0;for(const [key,session]of Object.entries(repository.tables.admin_browser_sessions))if(session.username===name){delete repository.tables.admin_browser_sessions[key];revoked++;}return {username:name,revoked};
 });
}
async function listAudit(repository,query={}) {
 repository=repository.__adminAuditTarget || repository;
 const limit=50;const offset=Math.min(10000,Math.max(0,Number.parseInt(query.offset,10)||0));
 const items=repository.pool?(await repository.pool.query(`SELECT * FROM admin_audit_events ORDER BY created_at DESC,id DESC LIMIT $1 OFFSET $2`,[limit,offset])).rows
  :[...(repository.tables.admin_audit_events || [])].reverse().slice(offset,offset+limit);
 return {items,offset,limit,has_more:items.length===limit && offset<10000};
}
async function recordExportRequest(repository,req) {
 repository=repository.__adminAuditTarget || repository;
 const context=requestContext.getStore();if(!context)return;
 await appendAudit(repository,{id:crypto.randomUUID(),...context,action:'export_requested',target_ids:[],before:{},after:{module:req.path.split('/')[1]},requestId:req.id});
}
module.exports={listAccounts,createAccount,updateAccount,revokeSessions,listAudit,recordExportRequest,permissionsFor};

async function changeOwnPassword(repository,name,input) {
 repository=repository.__adminAuditTarget || repository;
 const payload=parse(z.object({current_password:z.string().min(1).max(512),new_password:password}).strict(),input);
 const passwordHash=await bcrypt.hash(payload.new_password,12);
 return runAuditedMutation(repository,'changeOwnPassword',[name],async()=>{
  const account=await repository.getAdminUser(name);
  if(!account?.active || !await bcrypt.compare(payload.current_password,account.password_hash))throw new ValidationError('The current password is incorrect.');
  if(repository.pool){
   await repository.pool.query('UPDATE admin_users SET password_hash=$2,updated_at=clock_timestamp() WHERE username=$1',[name,passwordHash]);
   await repository.pool.query('DELETE FROM admin_browser_sessions WHERE username=$1',[name]);
  }else{
   account.password_hash=passwordHash;
   for(const [key,session] of Object.entries(repository.tables.admin_browser_sessions))if(session.username===name)delete repository.tables.admin_browser_sessions[key];
  }
  return {username:name,credentials_reset:true};
 });
}
module.exports.changeOwnPassword=changeOwnPassword;
