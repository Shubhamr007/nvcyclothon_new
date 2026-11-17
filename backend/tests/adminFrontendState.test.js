describe('Admin frontend state ownership',()=>{
 it('drops stale results from an earlier session but preserves results after token renewal',async()=>{
  const {createSessionBoundaryMiddleware}=await import('../../client/src/store/sessionBoundary.js');
  const seen=[];const dispatch=createSessionBoundaryMiddleware()({})(action=>seen.push(action.type));
  dispatch({type:'load/pending',meta:{requestId:'old',requestStatus:'pending'}});
  dispatch({type:'auth/clearAccessToken'});
  dispatch({type:'load/fulfilled',meta:{requestId:'old',requestStatus:'fulfilled'}});
  expect(seen).not.toContain('load/fulfilled');
  dispatch({type:'load/pending',meta:{requestId:'new',requestStatus:'pending'}});
  dispatch({type:'auth/setAdminSession'});
  dispatch({type:'load/fulfilled',meta:{requestId:'new',requestStatus:'fulfilled'}});
  expect(seen).toContain('load/fulfilled');
 });
 it('serializes budget writes and uses the acknowledged revision for later edits',async()=>{
  const {createFinanceSaveQueue}=await import('../../client/src/features/admin/finance/saveQueue.js');
  let release;const gate=new Promise(r=>release=r);const writes=[];
  const queue=createFinanceSaveQueue(async(payload,revision)=>{writes.push({payload,revision});if(writes.length===1)await gate;return {updated_at:`r${writes.length}`};});
  queue.reset('r0');const first=queue.save({amount:1});const second=queue.save({amount:2});const third=queue.save({amount:3});
  expect(writes).toHaveLength(1);release();await Promise.all([first,second,third]);
  expect(writes).toEqual([{payload:{amount:1},revision:'r0'},{payload:{amount:3},revision:'r1'}]);
 });
 it('blocks further autosaves after a conflict instead of overwriting a remote budget',async()=>{
  const {createFinanceSaveQueue}=await import('../../client/src/features/admin/finance/saveQueue.js');
  const write=vi.fn().mockRejectedValue(Object.assign(new Error('Conflict'),{status:409}));const queue=createFinanceSaveQueue(write);
  await expect(queue.save({amount:1})).rejects.toThrow('Conflict');await expect(queue.save({amount:2})).rejects.toThrow('Conflict');expect(write).toHaveBeenCalledTimes(1);
  queue.reset('fresh');write.mockResolvedValueOnce({updated_at:'next'});await queue.save({amount:2});expect(write).toHaveBeenCalledTimes(2);
 });
 it('clears cached domain records and drafts on sign out',async()=>{
  const {store}=await import('../../client/src/store/store.js');
  const {fetchPartners}=await import('../../client/src/store/slices/partnersSlice.js');
  store.dispatch(fetchPartners.pending('session-cache'));
  store.dispatch(fetchPartners.fulfilled([{id:10,email:'private@example.invalid'}],'session-cache'));
  expect(store.getState().partners.items).toHaveLength(1);
  store.dispatch({type:'auth/clearAccessToken'});
  expect(store.getState().partners.items).toEqual([]);
  expect(store.getState().settings.data).toBeNull();
 });
 it('retains protected partner/vendor records and ignores outdated searches',async()=>{
  for(const [name,fetchName,deleteName] of [['partners','fetchPartners','deleteSelectedPartners'],['vendors','fetchVendors','deleteSelectedVendors']]){
    const module=name==='partners'?await import('../../client/src/store/slices/partnersSlice.js'):await import('../../client/src/store/slices/vendorsSlice.js');
    const slice=module[`${name}Slice`];const reducer=slice.reducer;const fetch=module[fetchName];const remove=module[deleteName];
    let state=reducer(undefined,{type:'init'});state=reducer(state,fetch.pending('old'));state=reducer(state,fetch.pending('new'));
    state=reducer(state,fetch.fulfilled([{id:1},{id:2}],'new'));state=reducer(state,fetch.fulfilled([{id:99}],'old'));
    expect(state.items.map(r=>r.id)).toEqual([1,2]);
    state=reducer(state,remove.fulfilled({result:{deleted:1,skipped:1},deletedIds:[1]},'delete'));
    expect(state.items.map(r=>r.id)).toEqual([2]);
  }
 });
});
