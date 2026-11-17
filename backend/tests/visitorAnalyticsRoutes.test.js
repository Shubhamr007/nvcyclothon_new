const request = require('supertest');
const {buildApplication} = require('../src/bootstrap');
describe('Visitor analytics API',()=>{
  let runtime,token;
  beforeAll(async()=>{
    runtime = await buildApplication({env:{NODE_ENV:'test',ENVIRONMENT:'test',DB_BACKEND:'mock',ADMIN_AUTH_ENABLED:'true',ADMIN_API_KEY:'visitor-analytics-test-key',ALLOWED_HOSTS:'127.0.0.1,localhost',CASHFREE_ENABLED:'false',EMAIL_ENABLED:'false'},logger:{info(){},error(){},log(){}}});
    const login=await request(runtime.app).post('/api/admin/session').send({admin_key:'visitor-analytics-test-key'}); token=login.body.access_token;
  });
  afterAll(async()=>{await runtime?.close();});
  it('requires an admin session',async()=>{
    const response=await request(runtime.app).get('/api/admin/visitor-analytics?from=2026-11-15&to=2026-11-15'); expect(response.statusCode).toBe(401);
  });
  it('validates dates and returns a map-ready snapshot for a selected date',async()=>{
    const invalid=await request(runtime.app).get('/api/admin/visitor-analytics?to=not-a-date').set('Authorization',`Bearer ${token}`); expect(invalid.statusCode).toBe(400);
    const valid=await request(runtime.app).get('/api/admin/visitor-analytics?from=2026-11-15&to=2026-11-15').set('Authorization',`Bearer ${token}`);
    expect(valid.statusCode).toBe(200); expect(valid.body.range).toMatchObject({from:'2026-11-15',to:'2026-11-15',timezone:'UTC'});expect(valid.body.hourly).toHaveLength(24);expect(valid.body.countries).toEqual(expect.any(Array));expect(valid.body.buckets).toEqual(expect.any(Array));
  });
});
