const { PostgresRepository } = require('../src/db/postgresRepository');
const { defaultSiteSettings } = require('../src/db/mockRepository');
const { loadConfig } = require('../src/config');
const { DatabaseRateLimitStore } = require('../src/services/rateLimitStore');
const { createRateLimiter } = require('../src/middleware/rateLimit');
const { normalizeRegistrationInput } = require('../src/services/validation');

// Never default to .env or a developer/production database. Explicit disposable DB only.
const connection = process.env.REGISTRATION_TEST_DATABASE_URL;
if (connection) {
  const url = new URL(connection);
  if (url.hostname !== '127.0.0.1' || url.port !== '54329' || url.pathname !== '/registration_regression' || url.username !== 'regression_test') throw new Error('Refusing to run destructive regression fixtures outside the isolated local test database');
}
const suite = connection ? describe : describe.skip;
suite('Real PostgreSQL registration concurrency regression', () => {
  let repo, second;
  const rider = (email='concurrent@example.com') => normalizeRegistrationInput({full_name:"Rider O'Connor",email,phone:'+919876543210',age:30,city:'Rewa',gender:'Male',ride_category:'10 Km Green Ride',t_shirt_size:'M',waiver_accepted:true,privacy_accepted:true});
  const order = async ({receipt}) => ({id:receipt,payment_session_id:'isolated_test_session',mode:'sandbox'});
  beforeAll(async()=>{
    const config=loadConfig({ENVIRONMENT:'test',NODE_ENV:'test',DATABASE_URL:connection,DB_BACKEND:'postgres',EMAIL_ENABLED:'false',CASHFREE_ENABLED:'false'});
    repo=new PostgresRepository(config); await repo.init(); second=new PostgresRepository(config);
    await new DatabaseRateLimitStore(repo).init();
  });
  beforeEach(async()=>{
    await repo.pool.query('TRUNCATE cyclothon_registrations RESTART IDENTITY CASCADE');
    await repo.pool.query('TRUNCATE rate_limit_hits');
    await repo.pool.query('TRUNCATE registration_email_verifications');
    await repo.pool.query('INSERT INTO site_settings (id,data,updated_at) VALUES (1,$1,NOW()) ON CONFLICT (id) DO UPDATE SET data=EXCLUDED.data,updated_at=NOW()',[defaultSiteSettings()]);
  });
  afterAll(async()=>{await second?.close();await repo?.close();});
  it('serializes same-email registrations across two independent connection pools',async()=>{
    const provider=vi.fn(order);
    const result=await Promise.allSettled([repo.createCyclothonRegistration(rider(),{paymentEnabled:true,createPaymentOrder:provider}),second.createCyclothonRegistration(rider('CONCURRENT@example.com'),{paymentEnabled:true,createPaymentOrder:provider})]);
    expect(result.filter(r=>r.status==='fulfilled')).toHaveLength(1);expect(result.filter(r=>r.status==='rejected')[0].reason.statusCode).toBe(409);expect(provider).toHaveBeenCalledTimes(1);
    expect(Number((await repo.pool.query('SELECT COUNT(*) FROM cyclothon_registrations')).rows[0].count)).toBe(1);
  });
  it('does not overbook the last place under concurrent requests',async()=>{
    await repo.updateRegistrationOperations({event_capacity:1,race_categories:Object.fromEntries(Object.keys(defaultSiteSettings().race_categories).map(name=>[name,{capacity:1}]))});
    const results=await Promise.allSettled([repo.createCyclothonRegistration(rider(),{paymentEnabled:true,createPaymentOrder:order}),second.createCyclothonRegistration(rider('other@example.com'),{paymentEnabled:true,createPaymentOrder:order})]);
    expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);expect(results.filter(r=>r.status==='rejected')[0].reason.statusCode).toBe(409);
  });
  it('reads pricing committed by Admin while checkout waits for the registration lock',async()=>{
    let release, acquired; const ready=new Promise(resolve=>{acquired=resolve;});const gate=new Promise(resolve=>{release=resolve;});
    const admin=repo.withTransaction(async client=>{await client.query('SELECT pg_advisory_xact_lock(20261018)');acquired();await gate;const settings=defaultSiteSettings();settings.race_categories['10 Km Green Ride']={...settings.race_categories['10 Km Green Ride'],early_bird:88800,regular:88800,last_week:88800};await client.query('UPDATE site_settings SET data=$1 WHERE id=1',[settings]);});
    await ready;
    const checkout=second.createCyclothonRegistration(rider(),{paymentEnabled:true,raceCategories:defaultSiteSettings().race_categories,createPaymentOrder:order});
    release();await admin;expect((await checkout).registration.registration_fee_paise).toBe(88800);
  });
  it('rolls back provider failure without leaving a participant or consuming a seat',async()=>{
    await expect(repo.createCyclothonRegistration(rider(),{paymentEnabled:true,createPaymentOrder:async()=>{throw new Error('simulated provider failure');}})).rejects.toThrow('simulated provider failure');
    expect(Number((await repo.pool.query('SELECT COUNT(*) FROM cyclothon_registrations')).rows[0].count)).toBe(0);
    expect((await repo.createCyclothonRegistration(rider(),{paymentEnabled:true,createPaymentOrder:order})).registration.payment_status).toBe('pending');
  });
  it('retains issued expired orders, blocks deletion, and records concurrent payment replays once',async()=>{
    const {registration}=await repo.createCyclothonRegistration(rider(),{paymentEnabled:true,createPaymentOrder:order});
    await repo.pool.query("UPDATE cyclothon_registrations SET created_at=NOW()-INTERVAL '1 hour' WHERE id=$1",[registration.id]);
    expect(await repo.cleanupExpiredPendingRegistrations()).toEqual([]);
    expect((await repo.deleteAdminRecords('registration',[registration.id])).skipped).toEqual([registration.id]);
    const payment={order_id:registration.payment_order_id,payment_id:'pg_verified_001',signature:'verified'};
    const results=await Promise.all([repo.verifyCyclothonPayment(registration.id,payment,'verified'),second.verifyCyclothonPayment(registration.id,payment,'verified')]);
    expect(results.filter(row=>row.payment_just_verified)).toHaveLength(1);expect(results.every(row=>row.status==='approved'&&row.payment_status==='paid')).toBe(true);
  });
  it('permits valid paid Admin approvals but rejects unpaid approvals atomically',async()=>{
    const first=await repo.createCyclothonRegistration(rider(),{paymentEnabled:true,createPaymentOrder:order});
    await expect(repo.updateRegistrationStatus(first.registration.id,'approved')).rejects.toMatchObject({code:'PAYMENT_REQUIRED'});
    await repo.verifyCyclothonPayment(first.registration.id,{order_id:first.registration.payment_order_id,payment_id:'pg_approved',signature:'verified'},'verified');
    await repo.updateRegistrationStatus(first.registration.id,'pending');
    expect((await repo.updateRegistrationStatus(first.registration.id,'approved')).status).toBe('approved');
    await repo.updateRegistrationStatus(first.registration.id,'pending');
    expect((await repo.bulkUpdateRegistrationStatus([first.registration.id],'approved')).updated).toBe(1);
  });
  it('consumes a follow-up token only once even with concurrent submissions',async()=>{
    const {registration}=await repo.createCyclothonRegistration(rider(),{paymentEnabled:true,createPaymentOrder:order});
    await repo.upsertRegistrationFollowupToken(registration.id,'isolated-hashed-token',new Date(Date.now()+60000));
    const data={address_line1:"12, Rider's Lane",state:'Madhya Pradesh',postal_code:'486001',emergency_contact:'+919876543210'};
    const results=await Promise.all([repo.submitRegistrationFollowup('isolated-hashed-token',data),second.submitRegistrationFollowup('isolated-hashed-token',data)]);
    expect(results.filter(Boolean)).toHaveLength(1);expect(await repo.getRegistrationFollowupByTokenHash('isolated-hashed-token')).toBeNull();
  });
  it('verifies OTP once across pools and consumes proof with the registration transaction',async()=>{
    const verification=require('../src/services/registrationEmailVerification');
    const challenge=await verification.createChallenge(repo,repo.config,'concurrent@example.com');
    const data={email:'concurrent@example.com',challenge_id:challenge.id,code:challenge.code};
    const results=await Promise.allSettled([verification.verifyChallenge(repo,repo.config,data),verification.verifyChallenge(second,repo.config,data)]);
    expect(results.filter(result=>result.status==='fulfilled')).toHaveLength(1);
    const token=results.find(result=>result.status==='fulfilled').value.verification_token;
    const {registration}=await repo.createCyclothonRegistration({...rider(),email_verification_token:token},{paymentEnabled:true,emailVerificationRequired:true,createPaymentOrder:order});
    expect((await repo.getRegistrationById(registration.id)).email_verified_at).toBeTruthy();
    expect((await repo.pool.query('SELECT consumed_at FROM registration_email_verifications WHERE id=$1',[challenge.id])).rows[0].consumed_at).toBeTruthy();
  });
  it('commits failed OTP attempts and rolls back proof consumption on provider failure',async()=>{
    const verification=require('../src/services/registrationEmailVerification');
    const challenge=await verification.createChallenge(repo,repo.config,'concurrent@example.com');
    await expect(verification.verifyChallenge(repo,repo.config,{email:'concurrent@example.com',challenge_id:challenge.id,code:'000000'})).rejects.toMatchObject({code:'EMAIL_CODE_INVALID'});
    expect((await repo.pool.query('SELECT attempts FROM registration_email_verifications WHERE id=$1',[challenge.id])).rows[0].attempts).toBe(1);
    const {verification_token}=await verification.verifyChallenge(repo,repo.config,{email:'concurrent@example.com',challenge_id:challenge.id,code:challenge.code});
    const data={...rider(),email_verification_token:verification_token};
    await expect(repo.createCyclothonRegistration(data,{emailVerificationRequired:true,paymentEnabled:true,createPaymentOrder:async()=>{throw new Error('provider failure');}})).rejects.toThrow('provider failure');
    expect((await repo.pool.query('SELECT consumed_at FROM registration_email_verifications WHERE id=$1',[challenge.id])).rows[0].consumed_at).toBeNull();
    expect((await repo.createCyclothonRegistration(data,{emailVerificationRequired:true,paymentEnabled:true,createPaymentOrder:order})).registration.email_verified_at).toBeTruthy();
  });
  it('updates review fields without changing locked identity or payment and keeps the link usable after rejection',async()=>{
    const {registration}=await repo.createCyclothonRegistration(rider(),{paymentEnabled:true,createPaymentOrder:order});
    await repo.upsertRegistrationFollowupToken(registration.id,'review-policy-token',new Date(Date.now()+60000));
    const review=await repo.getRegistrationFollowupByTokenHash('review-policy-token');
    expect(review).toMatchObject({email:'concurrent@example.com',phone:'+919876543210',ride_category:'10 Km Green Ride'});
    expect(review).not.toHaveProperty('payment_signature');expect(review).not.toHaveProperty('checkin_token');
    await expect(repo.submitRegistrationFollowup('review-policy-token',{emergency_contact:'+919111111111'})).rejects.toMatchObject({code:'CONTACT_DETAILS_LOCKED'});
    expect(await repo.getRegistrationFollowupByTokenHash('review-policy-token')).toBeTruthy();
    await repo.submitRegistrationFollowup('review-policy-token',{address_line1:'24 Cycle Road',address_line2:null,state:'Madhya Pradesh',postal_code:'485001',city:'Satna',gender:'Female',t_shirt_size:'L',organization_type:'Individual',media_consent_accepted:true});
    const updated=await repo.getRegistrationById(registration.id);
    expect(updated).toMatchObject({full_name:registration.full_name,email:registration.email,phone:registration.phone,city:'Satna',gender:'Female',t_shirt_size:'L',payment_status:'pending',registration_fee_paise:registration.registration_fee_paise});
    expect(await repo.getRegistrationFollowupByTokenHash('review-policy-token')).toBeNull();
  });
  it('reports an already clean schema without introducing an archive table',async()=>{
    const {cleanupLegacyPaymentColumns}=require('../src/db/legacyPaymentCleanup');
    await repo.pool.query('DROP TABLE IF EXISTS public.legacy_payment_archive');
    expect(await cleanupLegacyPaymentColumns(repo.pool)).toEqual({mode:'report-only',tables:[]});
    expect((await repo.pool.query("SELECT to_regclass('public.legacy_payment_archive') AS name")).rows[0].name).toBeNull();
  });
  it('archives historical provider-specific fields, removes them once, and preserves Cashfree verification',async()=>{
    const {cleanupLegacyPaymentColumns}=require('../src/db/legacyPaymentCleanup');
    await repo.pool.query('DROP TABLE IF EXISTS public.legacy_payment_archive');
    await repo.pool.query('ALTER TABLE cyclothon_registrations ADD COLUMN razorpay_order_id TEXT, ADD COLUMN razorpay_payment_id TEXT, ADD COLUMN razorpay_signature TEXT');
    try {
      const {registration}=await repo.createCyclothonRegistration(rider(),{paymentEnabled:true,createPaymentOrder:order});
      await repo.pool.query('UPDATE cyclothon_registrations SET razorpay_order_id=$1,razorpay_payment_id=$2,razorpay_signature=$3 WHERE id=$4',['old-order','old-payment','old-signature',registration.id]);
      const report=await cleanupLegacyPaymentColumns(repo.pool);
      expect(report.tables).toEqual([{table:'cyclothon_registrations',columns:['razorpay_order_id','razorpay_payment_id','razorpay_signature'],rows_with_legacy_data:1}]);
      expect((await repo.pool.query('SELECT razorpay_order_id FROM cyclothon_registrations WHERE id=$1',[registration.id])).rows[0].razorpay_order_id).toBe('old-order');
      const applied=await cleanupLegacyPaymentColumns(repo.pool,{apply:true});expect(applied.tables[0].archived_rows).toBe(1);
      const archived=(await repo.pool.query('SELECT source_table,source_id,legacy_fields FROM legacy_payment_archive')).rows;
      expect(archived).toEqual([{source_table:'cyclothon_registrations',source_id:String(registration.id),legacy_fields:{razorpay_order_id:'old-order',razorpay_payment_id:'old-payment',razorpay_signature:'old-signature'}}]);
      expect((await repo.getRegistrationById(registration.id)).payment_order_id).toBe(registration.payment_order_id);
      const paid=await repo.verifyCyclothonPayment(registration.id,{order_id:registration.payment_order_id,payment_id:'current-cashfree-payment',signature:'server-verified'},'server-verified');
      expect(paid).toMatchObject({payment_status:'paid',status:'approved',payment_provider:'cashfree',registration_fee_paise:registration.registration_fee_paise});
      expect((await cleanupLegacyPaymentColumns(repo.pool,{apply:true})).tables).toEqual([]);
      expect(Number((await repo.pool.query('SELECT COUNT(*) FROM legacy_payment_archive')).rows[0].count)).toBe(1);
    } finally {
      await repo.pool.query('ALTER TABLE cyclothon_registrations DROP COLUMN IF EXISTS razorpay_order_id, DROP COLUMN IF EXISTS razorpay_payment_id, DROP COLUMN IF EXISTS razorpay_signature');
    }
  });
  it('rolls back the archive and column removal if an external view depends on a legacy column',async()=>{
    const {cleanupLegacyPaymentColumns}=require('../src/db/legacyPaymentCleanup');
    await repo.pool.query('DROP TABLE IF EXISTS public.legacy_payment_archive');
    await repo.pool.query('ALTER TABLE cyclothon_registrations ADD COLUMN razorpay_order_id TEXT');
    await repo.pool.query('CREATE VIEW legacy_cleanup_dependency AS SELECT razorpay_order_id FROM cyclothon_registrations');
    try {
      await expect(cleanupLegacyPaymentColumns(repo.pool,{apply:true})).rejects.toMatchObject({code:'2BP01'});
      expect((await repo.pool.query("SELECT to_regclass('public.legacy_payment_archive') AS name")).rows[0].name).toBeNull();
      await expect(repo.pool.query('SELECT razorpay_order_id FROM cyclothon_registrations LIMIT 1')).resolves.toBeDefined();
    } finally {
      await repo.pool.query('DROP VIEW legacy_cleanup_dependency');
      await repo.pool.query('ALTER TABLE cyclothon_registrations DROP COLUMN razorpay_order_id');
    }
  });
  it('replaces obsolete provider defaults without relabelling historical transactions',async()=>{
    const {cleanupLegacyPaymentColumns}=require('../src/db/legacyPaymentCleanup');
    await repo.pool.query('DROP TABLE IF EXISTS public.legacy_payment_archive');
    await repo.pool.query("ALTER TABLE cyclothon_registrations ALTER COLUMN payment_provider SET DEFAULT 'razorpay'");
    try {
      const {registration}=await repo.createCyclothonRegistration(rider(),{paymentEnabled:true,createPaymentOrder:order});
      await repo.pool.query("UPDATE cyclothon_registrations SET payment_provider='razorpay' WHERE id=$1",[registration.id]);
      const report=await cleanupLegacyPaymentColumns(repo.pool);
      expect(report.tables).toEqual([{table:'cyclothon_registrations',columns:[],legacy_provider_defaults:['payment_provider'],rows_with_legacy_data:0}]);
      await cleanupLegacyPaymentColumns(repo.pool,{apply:true});
      const savedDefault=await repo.pool.query("SELECT column_default FROM information_schema.columns WHERE table_schema='public' AND table_name='cyclothon_registrations' AND column_name='payment_provider'");
      expect(savedDefault.rows[0].column_default).toContain('cashfree');
      expect((await repo.getRegistrationById(registration.id)).payment_provider).toBe('razorpay');
      expect((await cleanupLegacyPaymentColumns(repo.pool)).tables).toEqual([]);
    } finally {await repo.pool.query("ALTER TABLE cyclothon_registrations ALTER COLUMN payment_provider SET DEFAULT 'cashfree'");}
  });
  it('refuses to modify provider-specific columns in an unrelated table',async()=>{
    const {cleanupLegacyPaymentColumns}=require('../src/db/legacyPaymentCleanup');
    await repo.pool.query('CREATE TABLE legacy_cleanup_fixture (id INTEGER PRIMARY KEY,razorpay_order_id TEXT)');
    try {await expect(cleanupLegacyPaymentColumns(repo.pool,{apply:true})).rejects.toThrow('unsupported table');}
    finally {await repo.pool.query('DROP TABLE legacy_cleanup_fixture');}
  });
  it('reports India-day registration and confirmation counts consistently with participant filters',async()=>{
    const {start,end,day}=require('../src/services/registrationDay').registrationDay();
    const first=(await repo.createCyclothonRegistration(rider('today@example.com'),{paymentEnabled:true,createPaymentOrder:order})).registration;
    const second=(await repo.createCyclothonRegistration(rider('older@example.com'),{paymentEnabled:true,createPaymentOrder:order})).registration;
    const third=(await repo.createCyclothonRegistration(rider('cancelled@example.com'),{paymentEnabled:true,createPaymentOrder:order})).registration;
    await repo.pool.query('UPDATE cyclothon_registrations SET created_at=$1 WHERE id=$2',[start,first.id]);
    await repo.pool.query("UPDATE cyclothon_registrations SET created_at=$1,payment_verified_at=$2,payment_status='paid',status='approved' WHERE id=$3",[new Date(start.getTime()-1000),new Date(start.getTime()+1000),second.id]);
    await repo.pool.query("UPDATE cyclothon_registrations SET created_at=$1,payment_verified_at=$2,payment_status='paid',status='cancelled' WHERE id=$3",[end,new Date(start.getTime()+1000),third.id]);
    const result=await repo.getAnalytics();
    expect(result).toMatchObject({registration_day:day,registrations_today:1,confirmed_today:1,registrations_by_status:{pending:1,approved:1,cancelled:1}});
    const {filterRegistrationView}=await import('../../client/src/features/admin/participants/registrationViews.js');
    const rows=await repo.listRegistrations();
    expect(filterRegistrationView(rows,{kind:'registered_today',day}).map(row=>row.id)).toEqual([first.id]);
    expect(filterRegistrationView(rows,{kind:'confirmed_today',day}).map(row=>row.id)).toEqual([second.id]);
  });
  it('shares an exact registration rate budget across instances and accepts requests after expiry',async()=>{
    const first=createRateLimiter({store:new DatabaseRateLimitStore(repo)}), other=createRateLimiter({store:new DatabaseRateLimitStore(second)});
    const args={scope:'registration',key:'same-device',maximum:5,seconds:3600,message:'Too many attempts'};
    const outcomes=await Promise.allSettled(Array.from({length:10},(_,i)=>(i%2?first:other).checkAsync(args)));
    expect(outcomes.filter(o=>o.status==='fulfilled')).toHaveLength(5);expect(outcomes.filter(o=>o.status==='rejected').every(o=>o.reason.statusCode===429)).toBe(true);
    await repo.pool.query("UPDATE rate_limit_hits SET hit_at=NOW()-INTERVAL '2 hours'");await expect(other.checkAsync(args)).resolves.toBeUndefined();
  });
});
