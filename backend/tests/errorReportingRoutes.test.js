const request=require('supertest');
const {buildApplication}=require('../src/bootstrap');
describe('Safe request and browser diagnostics',()=>{
  let runtime,token,logger;
  beforeAll(async()=>{
    logger={error:vi.fn(),warn:vi.fn(),info:vi.fn(),log:vi.fn()};
    runtime=await buildApplication({env:{NODE_ENV:'test',ENVIRONMENT:'test',DB_BACKEND:'mock',ADMIN_AUTH_ENABLED:'true',ADMIN_API_KEY:'error-reporting-test-key',ALLOWED_HOSTS:'127.0.0.1,localhost',CASHFREE_ENABLED:'false',EMAIL_ENABLED:'false'},logger});
    token=(await request(runtime.app).post('/api/admin/session').send({admin_key:'error-reporting-test-key'})).body.access_token;
  });
  afterAll(async()=>{await runtime?.close();});
  it('returns matching support IDs for JSON/parser and date-validation failures',async()=>{
    const malformed=await request(runtime.app).post('/api/admin/session').set('Content-Type','application/json').send('{bad json');
    expect(malformed.statusCode).toBe(400);expect(malformed.body.request_id).toBe(malformed.headers['x-request-id']);expect(malformed.body.code).toBe('INVALID_JSON');
    const invalid=await request(runtime.app).get('/api/admin/visitor-analytics?to=bad').set('Authorization',`Bearer ${token}`);
    expect(invalid.body.code).toBe('VISITOR_DATE_INVALID');expect(invalid.body.request_id).toBe(invalid.headers['x-request-id']);
  });
  it('never exposes database exception messages in responses or new diagnostic records',async()=>{
    logger.error.mockClear();const original=runtime.repository.getVisitorAnalytics;
    runtime.repository.getVisitorAnalytics=async()=>{const error=new Error('SELECT secret password=never-log-this');error.code='42P01';throw error;};
    try{
      const response=await request(runtime.app).get('/api/admin/visitor-analytics').set('Authorization',`Bearer ${token}`).set('X-Request-ID','support-db-test');
      expect(response.statusCode).toBe(500);expect(response.body.request_id).toBe('support-db-test');expect(JSON.stringify(response.body)).not.toContain('never-log-this');
      const logs=logger.error.mock.calls.map(([line])=>JSON.parse(line));expect(logs).toEqual(expect.arrayContaining([expect.objectContaining({event:'http.request_failed',request_id:'support-db-test',cause_code:'42P01'})]));expect(JSON.stringify(logs)).not.toContain('never-log-this');
    }finally{runtime.repository.getVisitorAnalytics=original;}
  });
  it('authenticates browser reports and logs only an allowlist of fields',async()=>{
    const payload={incident_id:'incident-test',module:'visitor-map',code:'CLIENT_RENDER_FAILED',message:'private-data',authorization:'private-token',stack_frames:[{file:'AnalyticsTab.js',line:2,column:3},{file:'https://private.test/?token=secret',line:2,column:3}]};
    expect((await request(runtime.app).post('/api/admin/client-errors').send(payload)).statusCode).toBe(401);
    logger.error.mockClear();const response=await request(runtime.app).post('/api/admin/client-errors').set('Authorization',`Bearer ${token}`).send(payload);
    expect(response.statusCode).toBe(202);const logged=JSON.parse(logger.error.mock.calls[0][0]);expect(logged.incident_id).toBe('incident-test');expect(logged.stack_frames).toEqual([{file:'AnalyticsTab.js',line:2,column:3}]);expect(JSON.stringify(logged)).not.toContain('private');
  });
  it('bounds authenticated diagnostic traffic to prevent reporting loops',async()=>{
    runtime.resetRateLimits();
    let response;
    for(let index=0;index<61;index++)response=await request(runtime.app).post('/api/admin/client-errors').set('Authorization',`Bearer ${token}`).send({incident_id:`bounded-${index}`,module:'visitor-map',code:'CLIENT_RENDER_FAILED'});
    expect(response.statusCode).toBe(429);expect(response.body.code).toBe('RATE_LIMIT_EXCEEDED');expect(response.headers['retry-after']).toBe('60');
  });

});
