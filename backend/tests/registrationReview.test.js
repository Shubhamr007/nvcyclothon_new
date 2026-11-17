const request=require('supertest');
const crypto=require('crypto');
const {buildApplication}=require('../src/bootstrap');
const {registrationCreateSchema}=require('../src/services/validation');
const {reviewPatch}=require('../src/services/registrationReview');
describe('Registration review and mandatory address',()=>{
 let runtime,token,path;
 const base={full_name:'Review Rider',email:'review@example.com',phone:'+919876543210',age:30,city:'Rewa',gender:'Male',ride_category:'10 Km Green Ride',t_shirt_size:'M',waiver_accepted:true,privacy_accepted:true,address_line1:'12 Rider Lane',state:'Madhya Pradesh',postal_code:'486001'};
 const edit=extra=>({address_line1:'24 Cycle Road',address_line2:'Near park',city:'Satna',state:'Madhya Pradesh',postal_code:'485001',emergency_contact:'+919876543210',gender:'Female',t_shirt_size:'L',organization_type:'Individual',organization_name:null,media_consent_accepted:false,...extra});
 beforeAll(async()=>{runtime=await buildApplication({env:{ENVIRONMENT:'test',NODE_ENV:'test',DB_BACKEND:'mock',ADMIN_API_KEY:'review-test-admin-key',EMAIL_ENABLED:'false',CASHFREE_ENABLED:'false',ALLOWED_HOSTS:'127.0.0.1,localhost'},logger:{info(){},warn(){},error(){},log(){}}});});
 beforeEach(async()=>{runtime.repository.reset();runtime.resetRateLimits();
  runtime.repository.tables.cyclothon_registrations.push({...base,id:1,status:'approved',payment_status:'paid',registration_fee_paise:59900,emergency_contact:'+919876543210',checkin_token:'secret-pass',payment_signature:'private-signature',guardian_consent_accepted:false,media_consent_accepted:true});
  token=crypto.randomBytes(32).toString('base64url');await runtime.repository.upsertRegistrationFollowupToken(1,crypto.createHash('sha256').update(token).digest('hex'),new Date(Date.now()+60000));path=`/api/cyclothon/registrations/follow-up/${token}`;
 });
 afterAll(async()=>runtime?.close());
 it.each(['address_line1','state','postal_code','city'])('requires %s on registration',field=>{for(const value of [undefined,null,'',' ']) expect(registrationCreateSchema.safeParse({...base,[field]:value}).success).toBe(false);});
 it('accepts a full address without a second address line and rejects malformed PINs',()=>{
  expect(registrationCreateSchema.safeParse(base).success).toBe(true);
  for(const value of ['123','1234567','48600A'])expect(registrationCreateSchema.safeParse({...base,postal_code:value}).success).toBe(false);
 });
 it('returns saved review details without payment or entry secrets',async()=>{
  const result=await request(runtime.app).get(path);expect(result.status).toBe(200);expect(result.headers['cache-control']).toContain('no-store');
  expect(result.body.participant).toMatchObject({full_name:base.full_name,email:base.email,phone:base.phone,ride_category:base.ride_category,registration_fee_paise:59900,payment_status:'paid',address_line1:base.address_line1});
  for(const key of ['checkin_token','payment_signature','payment_id','payment_bank_reference'])expect(result.body.participant).not.toHaveProperty(key);
 });
 it('updates editable details once without changing identity, route or payment',async()=>{
  expect((await request(runtime.app).post(path).send(edit())).status).toBe(200);
  expect(runtime.repository.tables.cyclothon_registrations[0]).toMatchObject({id:1,full_name:base.full_name,email:base.email,phone:base.phone,city:'Satna',t_shirt_size:'L',gender:'Female',ride_category:base.ride_category,payment_status:'paid',registration_fee_paise:59900,media_consent_accepted:false});
  expect(runtime.repository.tables.cyclothon_registrations[0].media_consent_at).toBeNull();
  expect((await request(runtime.app).post(path).send(edit())).status).toBe(404);expect(runtime.repository.tables.cyclothon_registrations).toHaveLength(1);
 });
 it.each([{full_name:'Changed'},{email:'changed@example.com'},{phone:'+919111111111'},{age:10},{ride_category:'60 Km Road Challenge'},{registration_fee_paise:1},{payment_status:'paid'},{guardian_consent_accepted:true}])('rejects locked fields and protected state: %j',async extra=>{
  expect((await request(runtime.app).post(path).send(edit(extra))).status).toBe(400);expect((await request(runtime.app).get(path)).status).toBe(200);
 });
 it('locks existing emergency and guardian identity/contact values on the server',async()=>{
  expect((await request(runtime.app).post(path).send(edit({emergency_contact:'+919111111111'}))).status).toBe(400);
  const row=runtime.repository.tables.cyclothon_registrations[0];Object.assign(row,{age:12,guardian_name:'Guardian Name',guardian_relationship:'Mother',guardian_email:'guardian@example.com',guardian_phone:'+919111111111'});
  for(const key of ['guardian_name','guardian_email','guardian_phone']) expect(()=>reviewPatch(row,{[key]:key==='guardian_phone'?'+919222222222':key==='guardian_email'?'other@example.com':'Other Name'})).toThrow('locked');
 });
 it('allows missing legacy guardian details to be completed without recording consent',async()=>{
  runtime.repository.tables.cyclothon_registrations[0].age=12;
  const result=await request(runtime.app).post(path).send(edit({guardian_name:'Guardian Name',guardian_relationship:'Mother',guardian_email:'guardian@example.com',guardian_phone:'9111111111'}));expect(result.status).toBe(200);
  expect(runtime.repository.tables.cyclothon_registrations[0]).toMatchObject({guardian_name:'Guardian Name',guardian_phone:'+919111111111',guardian_consent_accepted:false});
 });
 it('rejects scripts and affiliation changes without an organization name',async()=>{
  expect((await request(runtime.app).post(path).send(edit({city:'<script>alert(1)</script>'}))).status).toBe(400);
  expect((await request(runtime.app).post(path).send(edit({organization_type:'Corporate',organization_name:''}))).status).toBe(400);
 });
});
