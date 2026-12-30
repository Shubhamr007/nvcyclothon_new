import React,{useEffect,useRef,useState} from 'react';
import {adminRequest} from '../../../api/http';
import {useAppSelector} from '../../../store/hooks';
import {NAVIGATION_GROUPS} from './AdminSidebar';
import {canOpenTab} from '../permissions';
import {DonutChart} from '../finance/charts/DonutChart';
import {RevenueSourcesChart} from '../finance/charts/RevenueSourcesChart';

export function RoleOverview({analytics={},onNavigate}) {
 const user=useAppSelector(state=>state.auth.user);
 return <div className="space-y-5"><header><h2 className="text-xl font-bold">Welcome, {user?.username}</h2><p className="mt-2 text-sm text-slate-600">Your {user?.role} workspace shows the sections available to your account.</p></header>
 <div className="grid gap-4 sm:grid-cols-2">{[
  ['Registrations',analytics.total_registrations,{kind:'all'}],
  ['Checked in',analytics.checked_in_registrations,null],
  ['Approved registrations',analytics.approved_registrations,null],
  ['Registered today (IST)',analytics.registrations_today,{kind:'registered_today',day:analytics.registration_day}],
  ['Confirmed today (IST)',analytics.confirmed_today,{kind:'confirmed_today',day:analytics.registration_day}],
  ['Awaiting payment or review',analytics.registrations_by_status?.pending,{kind:'pending'}],
 ].map(([label,value,context])=><div key={label} className="rounded-xl border border-slate-200 bg-white p-5">{context&&canOpenTab(user,'riders')?<button type="button" onClick={()=>onNavigate('riders',context)} className="w-full rounded text-left focus-visible:ring-2 focus-visible:ring-blue-600"><p className="text-sm text-blue-800 underline">{label} →</p><p className="mt-2 font-mono text-2xl font-bold">{Number(value || 0).toLocaleString('en-IN')}</p></button>:<><p className="text-sm text-slate-600">{label}</p><p className="mt-2 font-mono text-2xl font-bold">{Number(value || 0).toLocaleString('en-IN')}</p></>}</div>)}</div>
 <nav aria-label="Your workspace sections" className="grid gap-3 sm:grid-cols-2">{NAVIGATION_GROUPS.flatMap(group=>group.items).filter(item=>item.id!=='overview'&&canOpenTab(user,item.id)).map(item=><button type="button" key={item.id} onClick={()=>onNavigate(item.id)} className="rounded-lg border border-slate-200 bg-white p-4 text-left text-sm font-semibold text-[#0067b8] hover:bg-blue-50">Open {item.label} →</button>)}</nav></div>;
}
export function ReadOnlyFinance() {
 const token=useAppSelector(state=>state.auth.accessToken),tokenRef=useRef(token);tokenRef.current=token;
 const [data,setData]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(false);
 const load=async()=>{setLoading(true);setError('');try{setData(await adminRequest('/finance/summary',tokenRef.current));}catch(e){setError(e.message);}finally{setLoading(false);}};
 useEffect(()=>{void load();},[]);
 return <div className="space-y-5"><header className="flex flex-wrap justify-between gap-3"><div><h2 className="text-xl font-bold">Finance summary</h2><p className="mt-1 text-sm text-slate-600">Read-only management view. Commercial entries are manually confirmed; expenses are planned budgets.</p></div><button type="button" disabled={loading} onClick={load} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm">{loading?'Loading…':'Refresh summary'}</button></header>{error&&<p role="alert" className="text-sm text-rose-700">{error}</p>}{data&&<><div className="grid gap-4 sm:grid-cols-2">{[['Tracked income',data.grossRevenue],['Planned expenses',data.grossExpenses],['Modeled net position',data.netProfit],['Paid registrations',data.paidCount]].map(([label,value])=><div key={label} className="rounded-xl border border-slate-200 bg-white p-5"><p className="text-sm text-slate-600">{label}</p><p className="mt-2 font-mono text-2xl font-bold">{label==='Paid registrations'?'':'₹'}{Number(value || 0).toLocaleString('en-IN')}</p></div>)}</div><div className="finance-charts-grid"><DonutChart title="Operational cost distribution" categories={(data.expense_categories || []).map(category=>({...category,amount:data.categoryExpenses?.[category.id] || 0}))}/><RevenueSourcesChart summary={data}/></div></>}</div>;
}
