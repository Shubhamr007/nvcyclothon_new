import React,{useCallback,useEffect,useRef,useState} from 'react';
import {adminRequest} from '../../../api/http';
import {useAppSelector} from '../../../store/hooks';
import {Button} from '../../../components/ui/button';
import {AdminSlideOver} from '../components/AdminSlideOver';

const ACTIONS={login:'Signed in',logout:'Signed out',createAdminAccount:'Created administrator',updateAdminAccount:'Changed account access or password',changeOwnPassword:'Changed own password',revokeAdminSessions:'Signed out all devices',updateEventBudget:'Saved event budget',updateRegistrationOperations:'Changed pricing or capacity',updateSiteSettings:'Published website settings',updateRegistrationStatus:'Changed participant status',bulkUpdateRegistrationStatus:'Changed participant statuses',updateGuardianConsent:'Recorded guardian consent',bulkAssignCyclothonBatch:'Assigned participant batch',assignBibNumbers:'Assigned bib numbers',deleteAdminRecords:'Deleted selected records',enqueueJob:'Queued background task',cancelJob:'Cancelled background task',export_requested:'Requested an export'};
const actionLabel=(action)=>ACTIONS[action] || action.replace(/([a-z])([A-Z])/g,'$1 $2').replaceAll('_',' ');
const DESCRIPTIONS={owner:'Full access, accounts, audit history and assistant.',finance:'Finance budgets, pricing, exports and aggregate analytics.',operations:'Participants, volunteers, applications, documents and email jobs.',content:'Website settings, photos, members, offers and moderation.',viewer:'Read-only overview, Finance summary and visitor analytics.'};
export function AccessTab(){
 const {accessToken,user}=useAppSelector(s=>s.auth);const token=useRef(accessToken);token.current=accessToken;
 const [items,setItems]=useState([]),[history,setHistory]=useState([]),[offset,setOffset]=useState(0),[more,setMore]=useState(false);
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [editing,setEditing]=useState(null),[form,setForm]=useState({username:'',role:'viewer',active:true,password:''});
 const load=useCallback(async(page=0)=>{
  setLoading(true);setError('');
  try{const [accounts,audit]=await Promise.all([adminRequest('/accounts',token.current),adminRequest(`/audit-log?offset=${page}`,token.current)]);setItems(accounts.items);setHistory(audit.items);setOffset(audit.offset);setMore(audit.has_more);}
  catch(e){setError(`${e.message}${e.requestId?` Reference: ${e.requestId}`:''}`);}finally{setLoading(false);}
 },[]);
 useEffect(()=>{void load();},[load]);
 const open=(account)=>{setEditing(account || {new:true});setForm({username:account?.username || '',role:account?.role || 'viewer',active:account?.active ?? true,password:''});setError('');setNotice('');};
 const save=async(event)=>{
  event.preventDefault();setBusy(true);setError('');
  try{
   const payload=editing.new?{username:form.username,role:form.role,password:form.password}:{role:form.role,active:form.active,...(form.password?{password:form.password}:{})};
   await adminRequest(editing.new?'/accounts':`/accounts/${encodeURIComponent(editing.username)}`,token.current,{method:editing.new?'POST':'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
   setForm(current=>({...current,password:''}));setEditing(null);setNotice('Account saved. Existing sessions for edited accounts have ended; they must sign in again.');await load(0);
  }catch(e){setError(`${e.message}${e.requestId?` Reference: ${e.requestId}`:''}`);}finally{setBusy(false);}
 };
 const revoke=async(account)=>{
  if(!window.confirm(`Sign ${account.username} out of all devices?`))return;
  setBusy(true);setError('');try{await adminRequest(`/accounts/${encodeURIComponent(account.username)}/revoke-sessions`,token.current,{method:'POST'});setNotice(`All sessions for ${account.username} were ended.`);await load(offset);}catch(e){setError(e.message);}finally{setBusy(false);}
 };
 return <div className="space-y-5">
  <header className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-bold">Accounts & audit history</h2><p className="mt-1 text-sm text-slate-600">Give each team member their own account. Only Owners can manage access.</p></div><div className="flex gap-2"><Button variant="outline" disabled={loading||busy} onClick={()=>load(offset)}>Refresh</Button><Button onClick={()=>open(null)}>Add account</Button></div></header>
  {error&&<p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
  {notice&&<p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
  <div className="grid gap-3 sm:grid-cols-2">{Object.entries(DESCRIPTIONS).map(([role,description])=><div key={role} className="rounded-lg border border-slate-200 bg-white p-4 text-sm"><strong className="capitalize">{role}</strong><p className="mt-1 text-slate-600">{description}</p></div>)}</div>
  <section className="overflow-hidden rounded-xl border border-slate-200 bg-white"><div className="overflow-x-auto" role="region" aria-label="Administrator accounts" tabIndex={0}><table className="w-full min-w-[600px] text-left text-sm"><thead className="bg-slate-50"><tr>{['Username','Role','Access','Actions'].map(label=><th key={label} className="p-4">{label}</th>)}</tr></thead><tbody>{items.map(account=><tr key={account.username} className="border-t border-slate-100"><td className="p-4 font-semibold">{account.username}{account.username===user?.username?' (you)':''}</td><td className="p-4 capitalize">{account.role}</td><td className="p-4">{account.active?'Active':'Disabled'}</td><td className="flex flex-wrap gap-2 p-4"><Button size="sm" variant="outline" onClick={()=>open(account)} disabled={busy}>Edit access / password</Button><Button size="sm" variant="outline" onClick={()=>revoke(account)} disabled={busy}>Sign out all devices</Button></td></tr>)}</tbody></table></div></section>
  {loading&&<p role="status" className="text-sm text-slate-600">Loading accounts and history…</p>}
  <section className="rounded-xl border border-slate-200 bg-white p-4"><h3 className="font-bold">Recorded changes</h3><p className="mt-1 text-sm text-slate-600">Successful supported database changes are recorded with the transaction. Export requests are logged before generation; this does not prove a download was received. Times below use IST.</p><div className="mt-4 space-y-3">{history.map(entry=><article key={entry.id} className="rounded-lg border border-slate-200 p-3 text-sm"><div className="flex flex-wrap justify-between gap-2"><strong>{entry.actor} ({entry.actor_role ?? entry.role}) · {actionLabel(entry.action)}</strong><time className="text-slate-600">{new Date(entry.created_at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST</time></div><p className="mt-1 break-words text-slate-600">Record IDs: {entry.target_ids?.join(', ') || 'Module change'} · Reference: {entry.request_id || entry.requestId || 'Unavailable'}</p><details className="mt-2"><summary className="cursor-pointer font-semibold text-[#0067b8]">View recorded values</summary><pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded bg-slate-50 p-3 text-xs">{JSON.stringify({before:entry.before_data ?? entry.before,after:entry.after_data ?? entry.after},null,2)}</pre></details></article>)}{!loading&&!history.length&&<p className="text-sm text-slate-600">No changes have been recorded since audit history was enabled. Earlier changes are not backfilled.</p>}</div><div className="mt-4 flex flex-wrap items-center gap-3"><Button variant="outline" size="sm" disabled={loading||offset===0} onClick={()=>load(Math.max(0,offset-50))}>Newer</Button><span className="text-sm">Page {offset/50+1}</span><Button variant="outline" size="sm" disabled={loading||!more} onClick={()=>load(offset+50)}>Older</Button></div></section>
  <AdminSlideOver isOpen={Boolean(editing)} onClose={()=>{if(!busy)setEditing(null);}} title={editing?.new?'Add administrator':'Edit administrator'} width="max-w-lg">
   {editing&&<form onSubmit={save} className="space-y-4">
    <label className="block text-sm font-semibold">Username<input required disabled={!editing.new} autoComplete="off" pattern="[A-Za-z0-9][A-Za-z0-9._-]{1,119}" value={form.username} onChange={e=>setForm({...form,username:e.target.value})} className="mt-1 w-full rounded-lg border border-slate-300 p-3" /></label>
    <label className="block text-sm font-semibold">Role<select value={form.role} disabled={form.username===user?.username} onChange={e=>setForm({...form,role:e.target.value})} className="mt-1 w-full rounded-lg border border-slate-300 p-3">{Object.keys(DESCRIPTIONS).map(role=><option key={role} value={role}>{role}</option>)}</select><span className="mt-1 block text-xs font-normal text-slate-600">{DESCRIPTIONS[form.role]}</span></label>
    {!editing.new&&<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.active} disabled={form.username===user?.username} onChange={e=>setForm({...form,active:e.target.checked})}/>Account active</label>}
    <label className="block text-sm font-semibold">{editing.new?'Initial password':'New password (leave blank to keep current)'}<input required={editing.new} type="password" minLength={12} maxLength={72} autoComplete="new-password" value={form.password} onChange={e=>setForm({...form,password:e.target.value})} className="mt-1 w-full rounded-lg border border-slate-300 p-3"/><span className="mt-1 block text-xs font-normal text-slate-600">Use at least 12 characters. Share initial credentials through a private channel. Saving an existing account ends its sessions.</span></label>
    {error&&<p role="alert" className="text-sm text-rose-700">{error}</p>}
    <div className="flex flex-wrap gap-2"><Button type="submit" disabled={busy}>{busy?'Saving…':'Save account'}</Button><Button variant="outline" disabled={busy} onClick={()=>setEditing(null)}>Cancel</Button></div>
   </form>}
  </AdminSlideOver>
 </div>;
}
