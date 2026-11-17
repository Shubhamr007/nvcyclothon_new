const { safeId,errorDiagnostic,requestDiagnostics } = require('../src/services/diagnosticLog');
const {parseVisitorRange,buildVisitorAnalytics,countryForTimezone} = require('../src/services/visitorAnalytics');
const range = parseVisitorRange({from:'2026-11-15',to:'2026-11-15'});

it('rejects unsafe request IDs and logs only safe error frame coordinates',()=>{
  expect(safeId('support-123')).toBe('support-123');expect(safeId('a'.repeat(100))).toBe(null);expect(safeId('x\nforged')).toBe(null);
  const error = new Error('password=private-token email=person@example.com');
  error.code='42P01';error.stack='Error: password=private-token\n    at read (/srv/app/postgresRepository.js:90:12)';
  const details=errorDiagnostic(error);
  expect(details).toMatchObject({error_name:'Error',cause_code:'42P01',stack_frames:[{file:'postgresRepository.js',line:90,column:12}]});
  expect(JSON.stringify(details)).not.toContain('private-token');expect(JSON.stringify(details)).not.toContain('person@example.com');
});
it('assigns request IDs before parser and route validation without logging query data',()=>{
  const logger={warn:vi.fn(),error:vi.fn()};let finished;
  const req={method:'GET',header:()=> 'bad\nrequest',route:{path:'/visitor-analytics'},baseUrl:'/api/admin',query:{secret:'private'},body:{admin_key:'private'}};
  const res={statusCode:500,setHeader:vi.fn(),on:(_,fn)=>{finished=fn;},getHeader:()=>req.id};
  requestDiagnostics(logger)(req,res,()=>{});expect(req.id).toMatch(/^[a-f0-9-]{36}$/);
  finished();const record=JSON.parse(logger.error.mock.calls[0][0]);expect(record).toMatchObject({event:'http.request_failed',request_id:req.id,route:'/api/admin/visitor-analytics',status:500});expect(JSON.stringify(record)).not.toContain('private');
});
it('does not treat object prototype keys as timezone countries',()=>{
  for(const key of ['constructor','__proto__','toString'])expect(countryForTimezone(key)).toBe('ZZ');
});
it('rejects malformed analytics rows with a stable support code',()=>{
  for(const row of [{day:'2026-11-15',hour:25,count:1},{day:'2026-11-15',hour:null,count:1},{day:'2026-11-15',hour:1,count:-1},{day:'2026-11-16',hour:1,count:1}]) {
    try{buildVisitorAnalytics([row],range);throw new Error('Expected invalid-data failure');}catch(error){expect(error.code).toBe('VISITOR_DATA_INVALID');}
  }
});
it('maps failures to action-oriented UI messages without raw server details',async()=>{
  const {analyticsError}=await import('../../client/src/features/admin/analytics/analyticsErrors.js');
  const raw='SELECT * FROM secrets password=private';
  for(const status of [400,401,403,408,429,500,502,503]){
    const error=analyticsError({status,message:raw,requestId:'support-123'});
    expect(error.message).not.toContain('private');expect(error.requestId).toBe('support-123');expect(error.title.length).toBeGreaterThan(4);
  }
  expect(analyticsError({status:401}).retryable).toBe(false);
  expect(analyticsError({code:'VISITOR_RANGE_TOO_LARGE',status:400}).message).toContain('366');
});
it('validates the complete report snapshot before rendering',async()=>{
  const {validateVisitorSnapshot}=await import('../../client/src/features/admin/analytics/visitorScope.js');
  const valid=buildVisitorAnalytics([{day:'2026-11-15',hour:1,count:3,timezone:'Asia/Kolkata'}],range);
  expect(validateVisitorSnapshot(valid)).toBe(valid);
  for(const invalid of [{...valid,buckets:[{...valid.buckets[0],hour:50}]},{...valid,total_visits:99},{...valid,daily:[]},{...valid,countries:[{country:'invalid',name:'Invalid',count:3}]}])expect(()=>validateVisitorSnapshot(invalid)).toThrow();
});
it('deduplicates client error reporting and never sends raw exception messages',async()=>{
  const spy=vi.spyOn(console,'error').mockImplementation(()=>{});
  try {
    const {setDiagnosticTransport,reportClientError}=await import('../../client/src/utils/clientDiagnostics.js');
    const send=vi.fn().mockResolvedValue({});const clear=setDiagnosticTransport(send);
    const error=new Error('private password and participant email');error.stack='Error: private password\n at show (https://example.test/assets/AnalyticsTab-123.js:7:12)';
    const first=reportClientError({module:'visitor-map',error});const second=reportClientError({module:'visitor-map',error});
    expect(first).toBe(second);expect(send).toHaveBeenCalledTimes(1);expect(JSON.stringify(send.mock.calls)).not.toContain('private password');
    expect(send.mock.calls[0][0].stack_frames).toEqual([{file:'AnalyticsTab-123.js',line:7,column:12}]);clear();
  } finally {spy.mockRestore();}
});
it('keeps support references and does not label general service or session errors as payment failures',async()=>{
  const {normalizeError}=await import('../../client/src/utils/errorHandler.js');
  const service=normalizeError({name:'ApiError',status:503,message:'Service unavailable',requestId:'support-503'});
  expect(service.requestId).toBe('support-503');expect(service.message).not.toContain('deducted');expect(service.code).toBe('ERR_SERVICE_UNAVAILABLE');
  const session=normalizeError({name:'ApiError',status:401,message:'Admin authentication is required'});expect(session.title).toBe('Session Expired');
  expect(normalizeError({name:'ApiError',status:0,code:'ERR_NETWORK_OFFLINE'}).title).toBe('Connection Problem');
});
