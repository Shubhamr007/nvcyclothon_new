const {AsyncLocalStorage} = require('async_hooks');
const crypto = require('crypto');
const requestContext = new AsyncLocalStorage();
const transactionContext = new AsyncLocalStorage();
const MUTATIONS = new Set([
 'createProduct','updateProductBySlug','deleteProductBySlug','createUploadRecord',
 'changeOwnPassword','createAdminAccount','updateAdminAccount','revokeAdminSessions','enqueueJob','cancelJob',
 'updateEventBudget','updateRegistrationOperations','updateSiteSettings','updateRegistrationStatus','bulkUpdateRegistrationStatus',
 'updateGuardianConsent','bulkAssignCyclothonBatch','assignBibNumbers','deleteAdminRecords',
 'createVolunteerAccount','updateVolunteerAccount','moderateCommunityPost','deleteCommunityPost',
 'createPartnerApplication','updatePartnerApplicationStatus','updatePartnerDeliverable','createVendorApplication','updateVendorApplicationStatus',
 ...['Offer','ChiefGuest','GalleryItem','Delegation','OrganizingMember','SponsorshipTier'].flatMap(name=>['create','update','delete'].map(action=>action+name)),
]);
const FIELDS = new Set(['id','username','role','active','status','payment_status','bib_number','event_date','event_location','registration_open','partner_applications_open','vendor_applications_open','event_capacity','early_bird_limit','early_bird_enabled','expected_riders','average_ticket','setup_complete','updated_at','generated','updated','deleted','skipped','grossRevenue','grossExpenses','netProfit','regRevenue','sponsorRevenue','vendorRevenue','delegationRevenue','guardian_consent_accepted','guardian_consent_source','guardian_consent_at','batch_name','credentials_reset','revoked']);
function safeValues(value) {
 if (Array.isArray(value)) return value.slice(0,500).map(safeValues);
 if (!value || typeof value!=='object') return {};
 return Object.fromEntries(Object.entries(value).filter(([key,v])=>FIELDS.has(key)&&['string','number','boolean'].includes(typeof v)).map(([key,v])=>[key,typeof v==='string'?v.slice(0,240):v]));
}
function auditProjection(method,value) {
 const projection=safeValues(value);
 if(method==='updateEventBudget' && value && !Array.isArray(value)) {
  projection.budget_plan=safeValues(value.budget_plan || {});
  projection.commercial=Object.fromEntries(['sponsorships','vendors','delegations'].map(channel=>[channel,(value[channel] || []).map(item=>({id:String(item.id).slice(0,80),amount:Number(item.amount)||0,confirmed:item.confirmed===true}))]));
  projection.expense_lines=(value.expense_categories || []).flatMap(category=>(category.items || []).map(item=>({id:String(item.id).slice(0,80),category_id:String(category.id).slice(0,80),amount:Number(item.amount)||0,unit_cost:Number(item.unitCost ?? item.variablePerRider)||0,per_rider:item.isVariable===true})));
 }
 if(['updateSiteSettings','updateRegistrationOperations'].includes(method) && value && !Array.isArray(value)) {
  const settings=value.settings || value;
  projection.configuration=safeValues(settings);
  projection.race_categories=Object.fromEntries(Object.entries(settings.race_categories || {}).slice(0,20).map(([name,category])=>[name,Object.fromEntries(Object.entries(category).filter(([key,v])=>['capacity','min_age','max_age','early_bird','regular','last_week'].includes(key)&& (typeof v==='number'||v===null)))]));
 }
 return projection;
}
function getTransaction(repository) { const scope=transactionContext.getStore();return scope?.repository===repository?scope.client:null; }
function auditRequest(req,_res,next) {requestContext.run({actor:req.adminSession.subject,role:req.adminSession.role,requestId:req.id},next);}
async function appendAudit(repository,event) {
 if (repository.pool) await repository.pool.query(`INSERT INTO admin_audit_events(id,actor,actor_role,action,target_ids,before_data,after_data,request_id)
 VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb,$8)`,[event.id,event.actor,event.role,event.action,JSON.stringify(event.target_ids),JSON.stringify(event.before),JSON.stringify(event.after),event.requestId]);
 else (repository.tables.admin_audit_events ||= []).push({...event,created_at:new Date().toISOString()});
}
async function runAuditedMutation(repository,method,args,work) {
 const context=requestContext.getStore();
 const target=repository.__adminAuditTarget || repository;
 if (!context || context.auditing || !MUTATIONS.has(method)) return work();
 return target.withTransaction(async()=>requestContext.run({...context,auditing:true},async()=>{
   if (target.pool && ['updateEventBudget','updateRegistrationOperations','updateSiteSettings'].includes(method)) await target.pool.query('SELECT pg_advisory_xact_lock(20261018)');
   if (target.pool && ['changeOwnPassword','createAdminAccount','updateAdminAccount','revokeAdminSessions'].includes(method)) await target.pool.query('SELECT pg_advisory_xact_lock(260012)');
   const before=structuredClone(target.auditSnapshot?await target.auditSnapshot(method,args):{});
   const result=await work();
   if (result === null || result === false) return result;
   const targetArg=method==='deleteAdminRecords'?args[1]:method==='enqueueJob'?result?.id:args[0];
   const ids=Array.isArray(targetArg)?targetArg.slice(0,500):typeof targetArg==='number'||typeof targetArg==='string'?[String(targetArg).slice(0,120)]:result?.id?[result.id]:[];
   await appendAudit(target,{id:crypto.randomUUID(),...context,action:method,target_ids:ids,before:auditProjection(method,before),after:{...auditProjection(method,result),
     ...(method==='deleteAdminRecords'?{entity:args[0],deleted_ids:result.deleted,skipped_ids:result.skipped}:{}),
     changed_fields:Object.keys(args.find(value=>value && typeof value==='object' && !Array.isArray(value)) || {}).filter(key=>!['password','password_hash','admin_key','expected_updated_at'].includes(key)).slice(0,60),
   },requestId:context.requestId || null});
   return result;
 }));
}
module.exports={requestContext,transactionContext,getTransaction,auditRequest,runAuditedMutation,appendAudit,safeValues};
