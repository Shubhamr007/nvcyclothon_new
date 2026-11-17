let request;
beforeAll(async()=>{({request}=await import('../../client/src/api/http.js'));});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();});
it('keeps the backend support ID on API failures',async()=>{
  vi.stubGlobal('window',{setTimeout,clearTimeout});
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue({status:500,ok:false,headers:new Headers({'Content-Type':'application/json','X-Request-ID':'support-api-500'}),json:async()=>({detail:'Service unavailable',code:'INTERNAL_SERVER_ERROR',request_id:'support-api-500'})}));
  await expect(request('/admin/visitor-analytics')).rejects.toMatchObject({status:500,requestId:'support-api-500',code:'INTERNAL_SERVER_ERROR'});
});
it('times out even when the caller provides its own cancellation signal',async()=>{
  vi.useFakeTimers();vi.stubGlobal('window',{setTimeout,clearTimeout});
  vi.stubGlobal('fetch',vi.fn((_url,options)=>new Promise((_resolve,reject)=>options.signal.addEventListener('abort',()=>reject(new DOMException('aborted','AbortError'))))));
  const caller=new AbortController();const pending=request('/admin/visitor-analytics',{signal:caller.signal,timeoutMs:25});
  const assertion=expect(pending).rejects.toMatchObject({status:408,code:'ERR_TIMEOUT'});await vi.advanceTimersByTimeAsync(26);await assertion;expect(caller.signal.aborted).toBe(false);
});
it('preserves a response support ID when reading its body times out',async()=>{
  vi.useFakeTimers();vi.stubGlobal('window',{setTimeout,clearTimeout});
  vi.stubGlobal('fetch',vi.fn(async(_url,options)=>({status:200,ok:true,headers:new Headers({'Content-Type':'application/json','X-Request-ID':'support-body-timeout'}),json:()=>new Promise((_resolve,reject)=>options.signal.addEventListener('abort',()=>reject(new DOMException('aborted','AbortError'))))})));
  const pending=request('/admin/visitor-analytics',{timeoutMs:25});const assertion=expect(pending).rejects.toMatchObject({status:408,requestId:'support-body-timeout'});await vi.advanceTimersByTimeAsync(26);await assertion;
});
it('labels malformed successful JSON as an unreadable response with a support ID',async()=>{
  vi.stubGlobal('window',{setTimeout,clearTimeout});vi.stubGlobal('fetch',vi.fn().mockResolvedValue({status:200,ok:true,headers:new Headers({'Content-Type':'application/json','X-Request-ID':'support-json'}),json:async()=>{throw new SyntaxError('private body text');}}));
  await expect(request('/admin/visitor-analytics')).rejects.toMatchObject({code:'ERR_INVALID_RESPONSE',requestId:'support-json'});
});
it('correlates admin connection failures before any response arrives without adding headers to public reads',async()=>{
  vi.stubGlobal('window',{setTimeout,clearTimeout});
  const fetcher=vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));vi.stubGlobal('fetch',fetcher);
  let failure;try{await request('/admin/visitor-analytics');}catch(error){failure=error;}
  expect(failure.code).toBe('ERR_NETWORK_OFFLINE');expect(failure.requestId).toBe(fetcher.mock.calls[0][1].headers.get('X-Request-ID'));expect(failure.requestId).toBeTruthy();
  await request('/content/settings').catch(()=>{});expect(fetcher.mock.calls[1][1].headers.has('X-Request-ID')).toBe(false);
});
it('downloads binary documents through the same timeout and diagnostic path',async()=>{
  vi.stubGlobal('window',{setTimeout,clearTimeout});
  const data=new Blob(['workbook'],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  const fetcher=vi.fn().mockResolvedValue({status:200,ok:true,headers:new Headers({'Content-Type':data.type}),blob:async()=>data});vi.stubGlobal('fetch',fetcher);
  const {adminDownload}=await import('../../client/src/api/http.js');
  expect(await adminDownload('/finance/export-excel','token')).toBe(data);
  expect(fetcher.mock.calls[0][1].headers.get('X-Request-ID')).toBeTruthy();
  expect(fetcher.mock.calls[0][1].headers.get('Authorization')).toBe('Bearer token');
  expect(fetcher.mock.calls[0][1]).not.toHaveProperty('responseType');
});
