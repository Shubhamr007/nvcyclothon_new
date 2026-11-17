const {MockRepository} = require('../src/db/mockRepository');
const {PostgresRepository} = require('../src/db/postgresRepository');
const {escapeCsvCell} = require('../src/services/spreadsheet');
const {financeBudgetSchema} = require('../src/services/validation');

describe('Admin data consistency',()=>{
 it('keeps concurrent budget writers from accepting the same revision, including null',async()=>{
  const repository=new MockRepository();const budget={sponsorships:[],vendors:[],delegations:[],expense_categories:[]};
  const results=await Promise.allSettled([repository.updateEventBudget(budget,null),repository.updateEventBudget(budget,null)]);
  expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);
  expect(results.find(r=>r.status==='rejected').reason.statusCode).toBe(409);
  expect(financeBudgetSchema.safeParse(budget).success).toBe(false);
 });
 it('locks and reads the latest settings before merging separate writers',async()=>{
  const repository=Object.create(PostgresRepository.prototype);
  let data={event_location:'Old',event_budget:{updated_at:null}};let revision=0;let lock=Promise.resolve();const statements=[];
  repository.getSiteSettings=async()=>({...data,updated_at:new Date(revision).toISOString()});
  repository.getFinanceSummary=async()=>({...data.event_budget});
  repository.withTransaction=async fn=>{
    let unlock;const previous=lock;lock=new Promise(r=>unlock=r);await previous;
    try{return await fn({query:async(sql,args)=>{
      statements.push(sql);
      if(sql.startsWith('SELECT data'))return {rows:[{data:structuredClone(data),updated_at:new Date(revision)}]};
      if(sql.startsWith('UPDATE site_settings')){data=structuredClone(args[0]);revision++;return {rows:[{updated_at:new Date(revision)}]};}
      return {rows:[]};
    }});}finally{unlock();}
  };
  await Promise.all([repository.updateSiteSettings({event_location:'New'}),repository.updateEventBudget({sponsorships:[{id:'one',amount:10}]},null)]);
  expect(data.event_location).toBe('New');expect(data.event_budget.sponsorships[0].amount).toBe(10);
  expect(statements.some(sql=>sql.includes('FOR UPDATE'))).toBe(true);
  const stale=repository.updateEventBudget({sponsorships:[]},null);await expect(stale).rejects.toMatchObject({statusCode:409});
 });
 it('rejects a bulk transition atomically when a checked-in record is selected',async()=>{
  const repository=new MockRepository();repository.tables.cyclothon_registrations=[{id:1,status:'approved'},{id:2,status:'checked_in',checked_in_at:new Date().toISOString()}];
  await expect(repository.bulkUpdateRegistrationStatus([1,2],'cancelled')).rejects.toMatchObject({code:'CHECKIN_REVERSAL_REQUIRED'});
  expect(repository.tables.cyclothon_registrations[0].status).toBe('approved');
  await expect(repository.updateRegistrationStatus(2,'pending')).rejects.toMatchObject({statusCode:409});
 });
 it('requires capacity review before reinstating cancelled registrations',async()=>{
  const repository=new MockRepository();repository.tables.cyclothon_registrations=[{id:1,status:'cancelled'}];
  await expect(repository.updateRegistrationStatus(1,'approved')).rejects.toMatchObject({code:'REINSTATEMENT_REQUIRED'});
 });
 it('rejects impossible published dates and unsafe social URL schemes',()=>{
  const {siteSettingsPatchSchema}=require('../src/services/validation');
  expect(siteSettingsPatchSchema.safeParse({event_date:'2026-02-30'}).success).toBe(false);
  expect(siteSettingsPatchSchema.safeParse({social_links:{instagram:'javascript:alert(1)'}}).success).toBe(false);
  expect(siteSettingsPatchSchema.safeParse({event_date:'2028-02-29',social_links:{instagram:'https://instagram.com/example'}}).success).toBe(true);
 });
 it('keeps legitimate zero fees and paise precision without inventing revenue',()=>{
  const {calculateFinancialTotals}=require('../src/services/defaultBudget');
  const summary=calculateFinancialTotals([
    {payment_status:'paid',registration_fee_paise:0},
    {payment_status:'paid',registration_fee_paise:12345},
    {payment_status:'paid',registration_fee_paise:null,ride_category:'60 Km'},
  ]);
  expect(summary.regRevenue).toBe(123.45);expect(summary.regRevenuePaise).toBe(12345);
  expect(summary.paidCount).toBe(3);expect(summary.unpricedPaidCount).toBe(1);
 });
 it('invalidates PDF cache identity for participant, event and template changes',async()=>{
  const {documentFingerprint}=require('../src/services/documentStorage');
  const rider={id:1,full_name:'Rider',ride_category:'10 Km'};
  const settings={event_date:'2026-11-22',event_location:'Rewa'};
  const baseline=await documentFingerprint(rider,settings,null);
  expect(await documentFingerprint({...rider,full_name:'Updated rider'},settings,null)).not.toBe(baseline);
  expect(await documentFingerprint(rider,{...settings,event_date:'2026-11-23'},null)).not.toBe(baseline);
  expect(await documentFingerprint(rider,settings,null,{checkinPayload:'new-token'})).not.toBe(baseline);
  expect(await documentFingerprint(rider,settings,null)).toBe(baseline);
 });
 it('exports formula-leading input as text, preserving quoting and zero values',async()=>{
  const client=await import('../../client/src/utils/csvCell.js');
  for(const input of ['=1+2',' +SUM(1,2)','@test','\r=1','＝1+2','normal "name"',0,null]) {
    const value=escapeCsvCell(input);expect(value).toBe(client.escapeCsvCell(input));
    if(typeof input==='string'&&/[=+@＝]/.test(input))expect(value.startsWith('"\t')).toBe(true);
  }
  expect(escapeCsvCell(0)).toBe('"0"');expect(escapeCsvCell('normal "name"')).toBe('"normal ""name"""');
 });
});
