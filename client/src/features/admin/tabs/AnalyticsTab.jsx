import React, { useState, useEffect, useMemo, useRef } from "react";
import { Globe2, RefreshCw, ArrowLeft, MapPin } from "lucide-react";
import { adminRequest } from "../../../api/http";
import { LoadingIndicator } from "../../../components/LoadingIndicator";
import { useAppSelector } from "../../../store/hooks";
import { VisitorWorldMap } from "../analytics/VisitorWorldMap";
import { defaultVisitorDates, visitorScope, validateVisitorSnapshot } from "../analytics/visitorScope";
import "../analytics/visitorAnalytics.css";

import { analyticsError } from "../analytics/analyticsErrors";
import { AnalyticsErrorBoundary } from "../analytics/AnalyticsErrorBoundary";
import { reportClientError } from "../../../utils/clientDiagnostics";

const number = (value) => Number(value || 0).toLocaleString('en-IN');
export function AnalyticsTab(props) { return <AnalyticsErrorBoundary scope="visitor-analytics"><AnalyticsExplorer {...props} /></AnalyticsErrorBoundary>; }

function AnalyticsExplorer({ accessToken: propAccessToken }) {
  const authAccessToken = useAppSelector((state) => state.auth?.accessToken);
  const accessToken = propAccessToken || authAccessToken;
  const [draft,setDraft] = useState(defaultVisitorDates);
  const [range,setRange] = useState(()=>draft);
  const [reload,setReload] = useState(0);
  const [selected,setSelected] = useState('ALL');
  const [state,setState] = useState({data:null,loading:true,error:''});
  const requestVersion = useRef(0);
  useEffect(()=>{
    const version = ++requestVersion.current;
    if (!accessToken) return;
    const controller = new AbortController();
    setState((old)=>({...old,loading:true,error:''}));
    adminRequest(`/visitor-analytics?${new URLSearchParams(range)}`,accessToken,{ signal:controller.signal })
      .then((data)=>{validateVisitorSnapshot(data);if(version===requestVersion.current)setState({data,loading:false,error:null});})
      .catch((error)=>{
        if(controller.signal.aborted||version!==requestVersion.current)return;
        const friendly=analyticsError(error);
        if(friendly.status>=500 || friendly.status===408 || !friendly.status || friendly.code==='VISITOR_RESPONSE_INVALID') {
          const incident=reportClientError({module:'visitor-analytics',code:friendly.code,error,requestId:friendly.requestId});
          friendly.reference=friendly.requestId || incident;
        } else friendly.reference=friendly.requestId;
        setState((old)=>({...old,loading:false,error:friendly}));
      });
    return ()=>{requestVersion.current++;controller.abort();};
  },[accessToken,range,reload]);
  const data=state.data;
  const scope=useMemo(()=>visitorScope(data,selected),[data,selected]);
  const counts=useMemo(()=>Object.fromEntries((data?.countries||[]).map((row)=>[row.country,row.count])),[data]);
  const selectedName=selected==='ALL'?'Worldwide':selected==='ZZ'?'Unknown / not mapped':new Intl.DisplayNames(['en'],{type:'region'}).of(selected);
  const peak=Math.max(1,...scope.hourly.map((row)=>row.count));
  const dailyPeak=Math.max(1,...scope.daily.map((row)=>row.count));
  const daysLabel=data ? `${data.range.from} — ${data.range.to} · UTC` : '';
  function apply(event){event.preventDefault();setRange({...draft});}
  return (
    <div className="visitor-explorer">
      <header className="visitor-heading"><div><p>Audience insights</p><h1>Visitor analytics</h1><span>Explore page views by date and estimated country. Select a country on the map to see its activity.</span></div><button type="button" className="visitor-button" disabled={state.loading} onClick={()=>setReload((value)=>value+1)}><RefreshCw size={16} className={state.loading?'animate-spin':''}/>Refresh</button></header>
      <form className="visitor-date-filter" onSubmit={apply}><label>From (UTC)<input id="visitor-from-date" type="date" required value={draft.from} max={draft.to} onChange={(event)=>setDraft({...draft,from:event.target.value})}/></label><label>To (UTC)<input type="date" required value={draft.to} min={draft.from} onChange={(event)=>setDraft({...draft,to:event.target.value})}/></label><button type="submit" className="visitor-button is-primary" disabled={state.loading}>Apply dates</button><span>Up to 366 days per view</span></form>
      {state.error&&<div role="alert" className="visitor-error analytics-recovery"><h2>{state.error.title}</h2><p>{state.error.message}</p>{data&&<p>Showing the last successfully loaded date range below. It has not been refreshed.</p>}{state.error.reference&&<p className="analytics-support-reference">Support reference: <code>{state.error.reference}</code></p>}{state.error.status===401?<button type="button" onClick={()=>window.location.reload()}>Reload workspace</button>:state.error.retryable?<button type="button" onClick={()=>setReload((value)=>value+1)}>Try again</button>:state.error.status===400?<button type="button" onClick={()=>document.getElementById('visitor-from-date')?.focus()}>Review dates</button>:null}</div>}
      {!data&&state.loading?<div className="visitor-loading"><LoadingIndicator label="Loading audience map…"/></div>:data&&<>
        <div className="visitor-summary"><span><Globe2 size={17}/><strong>{number(data.total_visits)}</strong>page views</span><span><strong>{data.countries.filter((row)=>row.country!=='ZZ').length}</strong>estimated countries</span><span><strong>{number(data.unknown_visits)}</strong>unmapped views</span><small>{daysLabel}{state.loading?' · Updating…':''}</small></div>
        <div className="visitor-map-layout" aria-busy={state.loading}>
          <section className="visitor-map-panel" aria-labelledby="visitor-map-title"><div className="visitor-panel-heading"><div><h2 id="visitor-map-title">Audience around the world</h2><p>Country estimates from browser timezones</p></div><select aria-label="Select country or worldwide view" value={selected} onChange={(event)=>setSelected(event.target.value)} disabled={state.loading}><option value="ALL">Worldwide</option>{data.countries.map((row)=><option key={row.country} value={row.country}>{row.name} ({number(row.count)})</option>)}{selected!=='ALL'&&!data.countries.some((row)=>row.country===selected)&&<option value={selected}>{selectedName} (0)</option>}</select></div><AnalyticsErrorBoundary scope="visitor-map" resetKey={`${range.from}:${range.to}`}><VisitorWorldMap counts={counts} selected={selected} onSelect={setSelected} disabled={state.loading}/></AnalyticsErrorBoundary><p className="visitor-map-note">Illustrative boundaries · <a href="https://www.naturalearthdata.com/" target="_blank" rel="noreferrer">Natural Earth</a>. Small countries and unmapped views are also available in the country selector.</p></section>
          <aside className="visitor-country-panel" aria-labelledby="visitor-country-title"><div className="visitor-country-heading"><MapPin size={20}/><div><h2 id="visitor-country-title">{selectedName}</h2><p>{daysLabel}</p></div></div><p className="visitor-country-total" aria-live="polite">{number(scope.total)}<span>page views in this selection</span></p>{selected!=='ALL'&&<button className="visitor-world-reset" type="button" onClick={()=>setSelected('ALL')}><ArrowLeft size={15}/>Back to worldwide</button>}
          {scope.total===0?<p className="visitor-empty">No page views recorded for this country and date range.</p>:<><h3>Browser timezones</h3><ul className="visitor-timezones">{scope.timezones.map((row)=><li key={row.timezone}><span>{row.timezone}</span><strong>{number(row.count)}</strong></li>)}</ul></>}<p className="visitor-data-note">These are page views, not unique visitors. Browser timezones are an approximation of country, not verified physical locations. No IP addresses are collected by visitor tracking.</p></aside>
        </div>
        <section className="visitor-timeline-panel"><div className="visitor-panel-heading"><div><h2>Daily activity · {selectedName}</h2><p>Every date in the selected range, including days with no visits</p></div></div><div className="visitor-daily-chart" style={{gap: scope.daily.length > 90 ? 0 : scope.daily.length > 45 ? 1 : 2}} role="img" aria-label={`Daily page views for ${selectedName} from ${data.range.from} to ${data.range.to}. Exact values are in the daily data table below.`}>{scope.daily.map((row)=><div key={row.day} title={`${row.day}: ${number(row.count)} views`}><span style={{height:`${row.count/dailyPeak*100}%`}}/></div>)}</div><div className="visitor-chart-axis"><span>{data.range.from}</span><span>{data.range.to}</span></div><details><summary>View exact daily counts</summary><div className="visitor-daily-table"><table><thead><tr><th>Date (UTC)</th><th>Page views</th></tr></thead><tbody>{scope.daily.map((row)=><tr key={row.day}><td>{row.day}</td><td>{number(row.count)}</td></tr>)}</tbody></table></div></details></section>
        <section className="visitor-timeline-panel"><h2>Visits by hour · UTC</h2><div className="visitor-hourly-chart" role="img" aria-label={`Hourly page views across the selected dates for ${selectedName}. Exact values are available below.`}>{scope.hourly.map((row)=><div key={row.hour} title={`${String(row.hour).padStart(2,'0')}:00 UTC: ${number(row.count)} views`}><span style={{height:`${row.count/peak*100}%`}}/><small>{row.hour%3===0?String(row.hour).padStart(2,'0'):''}</small></div>)}</div><details><summary>View exact hourly counts</summary><div className="visitor-daily-table"><table><thead><tr><th>Hour (UTC)</th><th>Page views</th></tr></thead><tbody>{scope.hourly.map((row)=><tr key={row.hour}><td>{String(row.hour).padStart(2,'0')}:00</td><td>{number(row.count)}</td></tr>)}</tbody></table></div></details></section>
      </>}
    </div>
  );
}
