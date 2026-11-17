const request = require('supertest');
const { buildApplication } = require('../src/bootstrap');
const { PDFDocument } = require('pdf-lib');
const { issueAdminToken } = require('../src/services/security');

describe('Admin digital bib application', () => {
  let runtime, token;
  beforeAll(async () => {
    runtime = await buildApplication({ env: {
      NODE_ENV: 'test', ENVIRONMENT: 'test', DB_BACKEND: 'mock', ADMIN_AUTH_ENABLED: 'true',
      ADMIN_API_KEY: 'test-bib-admin-key', ALLOWED_HOSTS: '127.0.0.1,localhost',
      CASHFREE_ENABLED: 'false', EMAIL_ENABLED: 'false', OLLAMA_ENABLED: 'false',
      VOLUNTEER_CHECKIN_PIN: 'test-bib-volunteer-pin', VOLUNTEER_TOKEN_SECRET: 'test-bib-token-secret',
    }, logger: { info() {}, error() {}, log() {} } });
    const login = await request(runtime.app).post('/api/admin/session').send({ admin_key: 'test-bib-admin-key' }).expect(200);
    token = login.body.access_token;
  });
  afterAll(async () => runtime?.close());
  beforeEach(() => {
    token = issueAdminToken(runtime.config);
    runtime.repository.tables.cyclothon_registrations = [
      { id: 1, full_name: 'Test Adult', email: 'adult@example.test', ride_category: '10 Km Green Ride', status: 'approved', payment_status: 'paid' },
      { id: 2, full_name: 'Test Child', email: 'child@example.test', ride_category: 'Kid-o-thon', status: 'approved', payment_status: 'paid' },
      { id: 3, full_name: 'Test Unpaid', ride_category: '60 Km Road Challenge', status: 'pending', payment_status: 'pending' },
    ];
    runtime.repository.tables.bib_number_counters = {};
  });
  const generate = (ids) => request(runtime.app).post('/api/admin/registrations/bibs/generate')
    .set('Authorization', `Bearer ${token}`).send({ registration_ids: ids });

  it('requires admin authentication and strictly validates participant IDs', async () => {
    await request(runtime.app).post('/api/admin/registrations/bibs/generate').send({ registration_ids: [1] }).expect(401);
    token = issueAdminToken(runtime.config);
    const invalid = await generate(['1abc']);
    expect({ status: invalid.status, body: invalid.body }).toMatchObject({ status: 400, body: { code: 'VALIDATION_FAILED' } });
    await generate([]).expect(400);
  });

  it('generates the category formats, skips unpaid records and is safe to repeat', async () => {
    const first = await generate([2, 1, 3, 99]).expect(200);
    expect(first.body.items.map((r) => r.bib_number)).toEqual(['1001', 'K001']);
    expect(first.body.skipped).toEqual([{ id: 3, reason: 'payment_pending' }]);
    expect(first.body.missing_ids).toEqual([99]);
    const again = await generate([1, 2]).expect(200);
    expect(again.body).toMatchObject({ generated: 0, existing: 2 });
    const roster = await request(runtime.app).get('/api/admin/registrations').set('Authorization', `Bearer ${token}`).expect(200);
    expect(roster.body.find((r) => r.id === 2).bib_number).toBe('K001');
  });

  it('exports assigned bibs as a PDF without emailing participants', async () => {
    await generate([1, 2]).expect(200);
    const res = await request(runtime.app).post('/api/admin/registrations/bibs/pdf')
      .set('Authorization', `Bearer ${token}`).send({ registration_ids: [1, 2] }).expect(200);
    expect(res.headers['content-type']).toContain('application/pdf');
    expect((await PDFDocument.load(res.body)).getPageCount()).toBe(2);
    expect(runtime.repository.tables.cyclothon_registrations[0].checkin_token).toBeTruthy();
  });

  it('assigns a stable category bib when previewing a rider pass', async () => {
    await request(runtime.app).get('/api/admin/registrations/1/rider-pass-preview')
      .set('Authorization', `Bearer ${token}`).expect(200);
    expect(runtime.repository.tables.cyclothon_registrations[0].bib_number).toBe('1001');
    expect((await generate([1])).body).toMatchObject({ generated: 0, existing: 1 });
  });

  it('does not export unassigned, unpaid, cancelled or missing records', async () => {
    const pdf = (ids) => request(runtime.app).post('/api/admin/registrations/bibs/pdf')
      .set('Authorization', `Bearer ${token}`).send({ registration_ids: ids });
    await pdf([1]).expect(409);
    await pdf([3]).expect(409);
    await pdf([99]).expect(404);
    await generate([1]).expect(200);
    runtime.repository.tables.cyclothon_registrations[0].status = 'cancelled';
    await pdf([1]).expect(409);
  });

  it('exposes the assigned bib in volunteer QR check-in results', async () => {
    await generate([2]).expect(200);
    const qr = await runtime.repository.getOrCreateCheckinToken(2);
    const session = await request(runtime.app).post('/api/checkin/session')
      .send({ volunteer_pin: 'test-bib-volunteer-pin', volunteer_name: 'Test volunteer' }).expect(200);
    const scan = await request(runtime.app).post('/api/checkin/participants/scan')
      .set('Authorization', `Bearer ${session.body.access_token}`)
      .send({ scan_value: `nvcyclothon-checkin:${qr}` }).expect(200);
    expect(scan.body.participant.bib_number).toBe('K001');
  });
});
