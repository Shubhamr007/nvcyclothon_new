const request=require('supertest');
const nodemailer=require('nodemailer');
const {buildApplication}=require('../src/bootstrap');
const {loadConfig}=require('../src/config');
const {createChallenge,verifyChallenge}=require('../src/services/registrationEmailVerification');

describe('Registration email ownership verification',()=>{
 let runtime,transportSpy,fetchSpy;
 const sendMail=vi.fn();
 const email='rider@example.com';
 const rider=(extra={})=>({address_line1: "12 Rider Lane", state: "Madhya Pradesh", postal_code: "486001", full_name:'Email Rider',email,phone:'+919876543210',age:30,city:'Rewa',gender:'Male',ride_category:'10 Km Green Ride',t_shirt_size:'M',waiver_accepted:true,privacy_accepted:true,...extra});
 const sendCode=(address=email)=>request(runtime.app).post('/api/cyclothon/email-verification/request').send({email:address});
 const verify=(challenge,code,address=email)=>request(runtime.app).post('/api/cyclothon/email-verification/verify').send({email:address,challenge_id:challenge,code});
 async function proof(){const sent=await sendCode();expect(sent.status).toBe(202);const code=sendMail.mock.calls.at(-1)[0].text.match(/code is (\d{6})/)[1];const result=await verify(sent.body.challenge_id,code);expect(result.status).toBe(200);return result.body.verification_token;}
 beforeAll(async()=>{
  transportSpy=vi.spyOn(nodemailer,'createTransport').mockReturnValue({sendMail});
  runtime=await buildApplication({env:{NODE_ENV:'test',ENVIRONMENT:'test',DB_BACKEND:'mock',REGISTRATION_EMAIL_VERIFICATION_REQUIRED:'true',EMAIL_ENABLED:'true',SMTP_HOST:'smtp.example.invalid',SMTP_FROM_EMAIL:'event@example.invalid',ADMIN_AUTH_ENABLED:'true',ADMIN_API_KEY:'verification-test-secret',ALLOWED_HOSTS:'localhost,127.0.0.1',CASHFREE_ENABLED:'true',CASHFREE_ENVIRONMENT:'sandbox',CASHFREE_CLIENT_ID:'sandbox-test',CASHFREE_CLIENT_SECRET:'sandbox-secret'},logger:{info(){},warn(){},error(){},log(){}}});
 });
 beforeEach(()=>{
  runtime.repository.reset();runtime.resetRateLimits();runtime.config.emailEnabled=true;
  sendMail.mockReset();sendMail.mockResolvedValue({accepted:[email],messageId:'test-message'});
  fetchSpy=vi.spyOn(global,'fetch').mockImplementation(async(_url,options)=>({ok:true,json:async()=>({order_id:JSON.parse(options.body).order_id,payment_session_id:'verification_session',order_status:'ACTIVE'})}));
 });
 afterEach(()=>fetchSpy.mockRestore());afterAll(async()=>{await runtime.close();transportSpy.mockRestore();});
 it('requires verification in development and production even if a disable flag is supplied',()=>{
  expect(loadConfig({ENVIRONMENT:'development',REGISTRATION_EMAIL_VERIFICATION_REQUIRED:'false'}).registrationEmailVerificationRequired).toBe(true);
  expect(loadConfig({ENVIRONMENT:'test'}).registrationEmailVerificationRequired).toBe(false);
 });
 it('blocks direct registration without verification before provider checkout',async()=>{
  const result=await request(runtime.app).post('/api/cyclothon/registrations').send(rider());expect(result.status).toBe(400);expect(result.body.code).toBe('EMAIL_VERIFICATION_REQUIRED');expect(fetchSpy).not.toHaveBeenCalled();
 });
 it('emails the code without exposing it through the API or database',async()=>{
  const sent=await sendCode();expect(sent.status).toBe(202);const message=sendMail.mock.calls[0][0],code=message.text.match(/code is (\d{6})/)[1];
  expect(JSON.stringify(sent.body)).not.toContain(code);expect(runtime.repository.tables.registration_email_verifications[0]).not.toHaveProperty("code");expect(runtime.repository.tables.registration_email_verifications[0].code_hash).not.toBe(code);expect(message.to).toBe(email);
 });
 it('accepts format-valid addresses only after the recipient proves mailbox access',async()=>{
  const token=await proof();const result=await request(runtime.app).post('/api/cyclothon/registrations').send(rider({email_verification_token:token}));
  expect(result.status).toBe(201);expect(result.body.payment_status).toBe('pending');expect(runtime.repository.tables.cyclothon_registrations[0].email_verified_at).toBeTruthy();expect(runtime.repository.tables.registration_email_verifications[0].consumed_at).toBeTruthy();
 });
 it('binds verification to the exact normalized email and never trusts a frontend flag',async()=>{
  const token=await proof();const result=await request(runtime.app).post('/api/cyclothon/registrations').send(rider({email:'other@example.com',email_verification_token:token}));expect(result.status).toBe(400);expect(fetchSpy).not.toHaveBeenCalled();
  const forged=await request(runtime.app).post('/api/cyclothon/registrations').send(rider({email_verified:true}));expect(forged.status).toBe(400);
 });
 it('locks a challenge after five incorrect attempts, including a later correct code',async()=>{
  const sent=await sendCode(),code=sendMail.mock.calls[0][0].text.match(/code is (\d{6})/)[1];
  for(let i=0;i<5;i++) expect((await verify(sent.body.challenge_id,'000000')).status).toBe(400);
  expect((await verify(sent.body.challenge_id,code)).status).toBe(400);expect(runtime.repository.tables.registration_email_verifications[0].attempts).toBe(5);
 });
 it('enforces resend cooldown and IP throttling',async()=>{
  expect((await sendCode()).status).toBe(202);const again=await sendCode();expect(again.status).toBe(429);expect(again.headers['retry-after']).toBe('60');
  runtime.resetRateLimits();for(let i=0;i<10;i++) expect((await sendCode(`rider${i}@example.com`)).status).toBe(202);expect((await sendCode('next@example.com')).status).toBe(429);
 });
 it('rejects expired codes and already verified codes',async()=>{
  const sent=await sendCode(),code=sendMail.mock.calls[0][0].text.match(/code is (\d{6})/)[1];
  expect((await verify(sent.body.challenge_id,code)).status).toBe(200);expect((await verify(sent.body.challenge_id,code)).status).toBe(400);
  runtime.repository.tables.registration_email_verifications[0].expires_at=new Date(Date.now()-1000).toISOString();
  expect((await verify(sent.body.challenge_id,code)).status).toBe(400);
 });
 it('rejects expired or fabricated proof tokens before creating an order',async()=>{
  const token=await proof();runtime.repository.tables.registration_email_verifications[0].expires_at=new Date(Date.now()-1000).toISOString();
  for(const value of [token,'a'.repeat(64)]) expect((await request(runtime.app).post('/api/cyclothon/registrations').send(rider({email_verification_token:value}))).status).toBe(400);expect(fetchSpy).not.toHaveBeenCalled();
 });
 it('does not grant a proof when email sending fails or is disabled',async()=>{
  sendMail.mockRejectedValueOnce(Object.assign(new Error('recipient rejected'),{code:'EENVELOPE'}));
  expect((await sendCode()).status).toBe(503);expect(runtime.repository.tables.registration_email_verifications).toHaveLength(0);
  runtime.config.emailEnabled=false;expect((await sendCode('other@example.com')).status).toBe(503);
 });
 it('rolls back token consumption when payment order creation fails, allowing a safe retry',async()=>{
  const token=await proof();fetchSpy.mockRejectedValueOnce(new Error('simulated network failure'));
  expect((await request(runtime.app).post('/api/cyclothon/registrations').send(rider({email_verification_token:token}))).status).toBe(503);
  expect(runtime.repository.tables.registration_email_verifications[0].consumed_at).toBeNull();
  expect((await request(runtime.app).post('/api/cyclothon/registrations').send(rider({email_verification_token:token}))).status).toBe(201);
 });
 it('allows only one successful verification during concurrent OTP submissions',async()=>{
  const challenge=await createChallenge(runtime.repository,runtime.config,email);
  const results=await Promise.allSettled([verifyChallenge(runtime.repository,runtime.config,{email,challenge_id:challenge.id,code:challenge.code}),verifyChallenge(runtime.repository,runtime.config,{email,challenge_id:challenge.id,code:challenge.code})]);
  expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);
 });
});
