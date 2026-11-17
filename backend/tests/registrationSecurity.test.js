const request = require('supertest');
const crypto = require('crypto');
const { buildApplication } = require('../src/bootstrap');
const { registrationCreateSchema, registrationFollowupSchema } = require('../src/services/validation');
const { currentRegistrationPrice } = require('../src/services/registrationOperations');
const payload = (email = 'rider@example.com') => ({ address_line1: "12 Rider Lane", state: "Madhya Pradesh", postal_code: "486001", full_name: "Rider O’Connor", email, phone: '+919876543210', age: 28, city: 'Rewa', gender: 'Female', ride_category: '10 Km Green Ride', t_shirt_size: 'M', waiver_accepted: true, privacy_accepted: true });

describe('Registration security and payment regression', () => {
  let runtime, fetchSpy;
  const secret = 'registration-security-test-secret';
  beforeAll(async () => {
    runtime = await buildApplication({ env: { NODE_ENV:'test', ENVIRONMENT:'test', DB_BACKEND:'mock', EMAIL_ENABLED:'false', ADMIN_AUTH_ENABLED:'true', ADMIN_API_KEY:'regression-admin-test', ALLOWED_HOSTS:'127.0.0.1,localhost', CASHFREE_ENABLED:'true', CASHFREE_ENVIRONMENT:'sandbox', CASHFREE_CLIENT_ID:'regression-client', CASHFREE_CLIENT_SECRET:secret }, logger: { info(){}, error(){}, log(){} } });
  });
  beforeEach(() => {
    runtime.repository.reset(); runtime.resetRateLimits(); runtime.config.environment = 'test'; runtime.config.cashfreeEnabled = true;
    fetchSpy = vi.spyOn(global, 'fetch').mockImplementation(async (_url, options) => ({ ok:true, json:async () => ({ order_id:JSON.parse(options.body).order_id, payment_session_id:'sandbox_session', order_status:'ACTIVE' }) }));
  });
  afterEach(() => fetchSpy.mockRestore());
  afterAll(async () => runtime.close());
  const create = (data = payload()) => request(runtime.app).post('/api/cyclothon/registrations').send(data);
  const verify = (order) => request(runtime.app).post('/api/cyclothon/registrations/verify-order').send({order_id:order});
  const mockPaid = (amount, currency = 'INR', paymentId = 'cf_regression') => fetchSpy.mockImplementation(async () => ({ ok:true, json:async () => [{ payment_status:'SUCCESS', cf_payment_id:paymentId, payment_amount:amount, payment_currency:currency }] }));
  const webhook = (body, signed = true) => {
    const raw = JSON.stringify(body), timestamp = String(Date.now());
    let req = request(runtime.app).post('/api/cyclothon/webhook/cashfree').set('Content-Type','application/json');
    if (signed) req = req.set('x-webhook-timestamp',timestamp).set('x-webhook-signature',crypto.createHmac('sha256',secret).update(timestamp+raw).digest('base64'));
    return req.send(raw);
  };

  it.each(['full_name','city','address_line1','address_line2','state','organization_name','guardian_name','guardian_relationship','emergency_contact'])('rejects markup and control characters in %s', (field) => {
    for (const text of ['<script>alert(1)</script>', '<img src=x onerror=alert(1)>', 'Valid\u0000text', 'Valid\u202Etext']) expect(registrationCreateSchema.safeParse({...payload(),[field]:text}).success).toBe(false);
  });
  it('accepts international plain text and legitimate punctuation', () => {
    expect(registrationCreateSchema.safeParse({...payload(),address_line1: "12 Rider Lane", state: "Madhya Pradesh", postal_code: "486001", full_name:'अनुजा O’Connor',city:'São Paulo',address_line1:'A&B, Block 2'}).success).toBe(true);
  });
  it.each([{payment_status:'paid'},{registration_fee_paise:1},{status:'approved'},{__unexpected:true},{guardian_consent_accepted:true}])('rejects untrusted server fields and forged guardian consent: %j', async (extra) => {
    const result = await create({...payload(),...extra}); expect(result.status).toBe(400); expect(fetchSpy).not.toHaveBeenCalled(); expect(runtime.repository.tables.cyclothon_registrations).toHaveLength(0);
  });
  it('rejects opt-in without an alternate WhatsApp number and malformed follow-up fields', () => {
    expect(registrationCreateSchema.safeParse({...payload(),whatsapp_use_primary:false,whatsapp_opt_in:true}).success).toBe(false);
    expect(registrationFollowupSchema.safeParse({address_line1:'<script>x</script>',state:'MP',postal_code:'486001',emergency_contact:'9876543210'}).success).toBe(false);
  });
  it('keeps an active pending order on a duplicate submission, including case variants', async () => {
    const first = await create(); expect(first.status).toBe(201);
    const duplicate = await create(payload('RIDER@EXAMPLE.COM')); expect(duplicate.status).toBe(409);
    expect(runtime.repository.tables.cyclothon_registrations).toHaveLength(1);
    expect((await runtime.repository.getRegistrationByOrderId(first.body.checkout.order_id)).payment_status).toBe('pending');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
  it('serializes concurrent duplicate requests and only creates one provider order', async () => {
    const results = await Promise.all([create(),create()]); expect(results.map(r=>r.status).sort()).toEqual([201,409]); expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
  it('preserves old issued orders for delayed payment reconciliation while expired holds release capacity', async () => {
    const created = await create(); const row = runtime.repository.tables.cyclothon_registrations[0]; row.created_at = new Date(Date.now()-3600000);
    expect(await runtime.repository.cleanupExpiredPendingRegistrations()).toEqual([]);
    expect(await runtime.repository.getRegistrationByOrderId(created.body.checkout.order_id)).toBeTruthy();
  });
  it('enforces the registration rate limit with a retry interval and no extra provider orders', async () => {
    for(let i=0;i<5;i++) expect((await create(payload(`rate${i}@example.com`))).status).toBe(201);
    const denied = await create(payload('rate6@example.com')); expect(denied.status).toBe(429); expect(Number(denied.headers['retry-after'])).toBeGreaterThan(0); expect(fetchSpy).toHaveBeenCalledTimes(5);
  });
  it('rejects client price tampering and reads fresh Admin prices rather than stale options', async () => {
    expect((await create({...payload(),expected_fee_paise:1})).status).toBe(409); expect(fetchSpy).not.toHaveBeenCalled();
    runtime.repository.siteSettings.race_categories['10 Km Green Ride'] = { ...runtime.repository.siteSettings.race_categories['10 Km Green Ride'], regular:77700, early_bird:77700, last_week:77700 };
    const result = await runtime.repository.createCyclothonRegistration(payload(), { paymentEnabled:true, raceCategories:{'10 Km Green Ride':{regular:1,early_bird:1,last_week:1}},createPaymentOrder:async ({amountPaise}) => { expect(amountPaise).toBe(77700);return {id:'order_fresh',payment_session_id:'session'}; } });
    expect(result.registration.registration_fee_paise).toBe(77700);
  });
  it('checks Admin closure inside the repository as well as the public route', async () => {
    runtime.repository.siteSettings.registration_open = false;
    expect((await create()).status).toBe(403);
    await expect(runtime.repository.createCyclothonRegistration(payload(),{})).rejects.toThrow('currently closed'); expect(fetchSpy).not.toHaveBeenCalled();
  });
  it('fails closed in production when the payment gateway is disabled', async () => {
    runtime.config.environment = 'production'; runtime.config.cashfreeEnabled = false;
    expect((await create()).status).toBe(503); expect(runtime.repository.tables.cyclothon_registrations).toHaveLength(0);
  });
  it('does not accept sandbox payments as production registrations', async () => {
    runtime.config.environment = 'production';
    expect((await create()).status).toBe(503); expect(fetchSpy).not.toHaveBeenCalled();
  });
  it('does not allow Admin approval of an unpaid registration or deletion of an issued checkout', async () => {
    const first = await create();
    await expect(runtime.repository.updateRegistrationStatus(first.body.id, 'approved')).rejects.toMatchObject({code:'PAYMENT_REQUIRED'});
    expect((await runtime.repository.deleteAdminRecords('registration',[first.body.id])).skipped).toEqual([first.body.id]);
  });
  it('rolls back a failed provider order and permits a safe retry', async () => {
    fetchSpy.mockImplementationOnce(async () => ({ok:false,json:async()=>({message:'Provider unavailable'})}));
    expect((await create()).status).toBeGreaterThanOrEqual(400); expect(runtime.repository.tables.cyclothon_registrations).toHaveLength(0);
    expect((await create()).status).toBe(201);
  });
  it.each([[1,'INR'],[599,'USD'],[null,'INR'],[599.001,'INR'],[599,undefined]])('rejects mismatched provider amounts/currency %s %s', async (amount,currency) => {
    const first = await create(); mockPaid(amount,currency === undefined ? null : currency);
    expect((await verify(first.body.checkout.order_id)).status).toBe(400); expect(runtime.repository.tables.cyclothon_registrations[0].payment_status).toBe('pending');
  });
  it('confirms only server-verified matching payment, with replay-safe notifications and minimal public data', async () => {
    const first=await create(), order=first.body.checkout.order_id;
    const row=await runtime.repository.getRegistrationByOrderId(order); mockPaid(row.registration_fee_paise/100);
    const confirmation=vi.spyOn(runtime.repository,'recordEmailDelivery');
    const verified=await verify(order); expect(verified.status).toBe(200); expect(verified.body.status).toBe('approved');
    await vi.waitFor(()=>expect(confirmation).toHaveBeenCalledTimes(1));
    expect((await verify(order)).status).toBe(200); expect(confirmation).toHaveBeenCalledTimes(1); confirmation.mockRestore();
    const lookup=await request(runtime.app).get(`/api/cyclothon/registrations/by-order/${order}`);
    for(const key of ['email','phone','full_name','preferred_whatsapp_number','payment_bank_reference','checkin_token']) expect(lookup.body).not.toHaveProperty(key);
  });
  it('does not report cancelled registrations as successful payments', async () => {
    const first=await create(), row=runtime.repository.tables.cyclothon_registrations[0]; row.status='cancelled'; mockPaid(row.registration_fee_paise/100);
    const result=await verify(first.body.checkout.order_id); expect(result.status).toBe(409); expect(result.body.code).toBe('PAYMENT_REVIEW_REQUIRED'); expect(row.payment_status).toBe('paid'); expect(row.status).toBe('cancelled');
    expect((await verify(first.body.checkout.order_id)).status).toBe(409);
  });
  it('retains late payment facts but requires review if another rider took the expired seat', async () => {
    runtime.repository.siteSettings.event_capacity=1;
    const first=await create(), row=runtime.repository.tables.cyclothon_registrations[0]; row.created_at=new Date(Date.now()-3600000);
    expect((await create(payload('next@example.com'))).status).toBe(201); mockPaid(row.registration_fee_paise/100);
    expect((await verify(first.body.checkout.order_id)).status).toBe(409); expect(row.payment_status).toBe('paid'); expect(row.status).toBe('cancelled');
  });
  it('rejects unsigned and amount-tampered success webhooks; valid replays are idempotent', async () => {
    const first=await create(), row=runtime.repository.tables.cyclothon_registrations[0];
    const event={type:'PAYMENT_SUCCESS_WEBHOOK',data:{order:{order_id:first.body.checkout.order_id},payment:{cf_payment_id:'cf_webhook',payment_status:'SUCCESS',payment_amount:row.registration_fee_paise/100,payment_currency:'INR'}}};
    expect((await webhook(event,false)).status).toBe(401);
    expect((await webhook({...event,data:{...event.data,payment:{...event.data.payment,payment_amount:1}}})).status).toBe(400);
    expect((await webhook(event)).status).toBe(200); expect((await webhook(event)).status).toBe(200); expect(row.payment_id).toBe('cf_webhook');
  });
  it('rejects malformed registration IDs and mismatched order binding before requesting provider data', async () => {
    const first=await create();fetchSpy.mockClear();
    expect((await request(runtime.app).post(`/api/cyclothon/registrations/${first.body.id}abc/payment/verify`).send({order_id:first.body.checkout.order_id})).status).toBe(400);
    expect((await request(runtime.app).post(`/api/cyclothon/registrations/${first.body.id}/payment/verify`).send({order_id:'wrong_order'})).status).toBe(404); expect(fetchSpy).not.toHaveBeenCalled();
  });
  it('requires a valid, unexpired, single-use follow-up link and rejects extra fields',async()=>{
    const first=await create(), token=crypto.randomBytes(32).toString('base64url'),hash=crypto.createHash('sha256').update(token).digest('hex');
    await runtime.repository.upsertRegistrationFollowupToken(first.body.id,hash,new Date(Date.now()+60000));
    const path=`/api/cyclothon/registrations/follow-up/${token}`;
    const data={address_line1:'12 Rider Lane',state:'Madhya Pradesh',postal_code:'486001',emergency_contact:'9876543210'};
    expect((await request(runtime.app).post(path).send({...data,payment_status:'paid'})).status).toBe(400);
    expect((await request(runtime.app).post(path).send(data)).status).toBe(200);
    expect((await request(runtime.app).post(path).send(data)).status).toBe(404);
    await runtime.repository.upsertRegistrationFollowupToken(first.body.id,hash,new Date(Date.now()-60000));
    expect((await request(runtime.app).get(path)).status).toBe(404);
    expect(runtime.repository.tables.cyclothon_registrations[0].payment_status).toBe('pending');
  });
  it('fails closed for registration if the shared rate-limit database becomes unavailable',async()=>{
    const {DatabaseRateLimitStore}=require('../src/services/rateLimitStore');
    const store=new DatabaseRateLimitStore({pool:{query:async()=>{}},withTransaction:async()=>{throw new Error('simulated database outage');}});store.initialized=true;
    await expect(store.increment('registration','device',3600)).rejects.toMatchObject({statusCode:503,code:'REGISTRATION_UNAVAILABLE'});
  });
  it('uses India midnight for last-week pricing',()=>{
    const options={eventDate:'2026-11-22',categoryName:'10 Km Green Ride',category:{early_bird:1,regular:2,last_week:3},earlyBirdEnabled:false};
    expect(currentRegistrationPrice({...options,now:new Date('2026-11-14T18:29:59Z')}).amount_paise).toBe(2);
    expect(currentRegistrationPrice({...options,now:new Date('2026-11-14T18:30:00Z')}).amount_paise).toBe(3);
  });
});
