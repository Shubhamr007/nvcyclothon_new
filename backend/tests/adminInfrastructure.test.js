const request=require('supertest');
const {buildApplication}=require('../src/bootstrap');
let runtime, token;
beforeAll(async()=>{
 runtime=await buildApplication({env:{ENVIRONMENT:'test',NODE_ENV:'test',DB_BACKEND:'mock',ADMIN_API_KEY:'reliability-test-key',CASHFREE_ENABLED:'false',EMAIL_ENABLED:'false'},logger:{error(){},info(){},log(){}}});
 const login=await request(runtime.app).post('/api/admin/session').send({admin_key:'reliability-test-key'}).expect(200);token=login.body.access_token;
});
afterAll(async()=>{await runtime.close();});
afterEach(()=>vi.restoreAllMocks());
it('validates a browser session once when dispatching an Admin subrouter',async()=>{
 const lookup=vi.spyOn(runtime.repository,'getAdminBrowserSession');
 await request(runtime.app).get('/api/admin/jobs?summary=true').set('Authorization',`Bearer ${token}`).expect(200);
 expect(lookup).toHaveBeenCalledTimes(1);
});
it('separates dependency readiness from liveness',async()=>{
 await request(runtime.app).get('/api/ready').expect(200);
 runtime.repository.pool={query:vi.fn().mockRejectedValue(new Error('private database failure'))};
 try {
   const response=await request(runtime.app).get('/api/ready').expect(503);
   expect(JSON.stringify(response.body)).not.toContain('private database');
   await request(runtime.app).get('/api/health').expect(200);
 }finally{delete runtime.repository.pool;}
});
