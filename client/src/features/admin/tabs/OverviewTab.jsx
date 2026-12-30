import {indiaDay} from "../participants/registrationViews";
import React, { memo, useCallback, useEffect, useMemo, useState, useRef } from "react";
import { motion } from "framer-motion";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Award,
  Bike,
  Building2,
  CheckCircle2,
  Clock3,
  RefreshCw,
  Store,
  Users,
} from "lucide-react";
import { adminRequest } from "../../../api/http";
import { refreshDomains } from "../hooks/refreshDomains";
import { fetchAdminJobs } from "../../../api/jobs";
import { useAppSelector } from "../../../store/hooks";
import { Progress } from "../../../components/ui/progress";
import { StatusBadge } from "../components/StatusBadge";
import { AiInsightsPanel } from "../ai/AiInsightsPanel";

const PARTNER_REVIEW_STATUSES = new Set(["SUBMITTED", "UNDER_REVIEW", "SHORTLISTED", "NEGOTIATION"]);
const VENDOR_REVIEW_STATUSES = new Set(["SUBMITTED", "UNDER_REVIEW"]);

function countStatuses(rows = []) {
  return rows.reduce((total, row) => total + Number(row.count || 0), 0);
}

function countReviewStatuses(rows = [], statuses) {
  return rows.reduce((total, row) => total + (statuses.has(String(row.status || "").toUpperCase()) ? Number(row.count || 0) : 0), 0);
}

function formatRelativeTime(value) {
  if (!value) return "Time unavailable";
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return "Time unavailable";
  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(value).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

function friendlyJobName(type) {
  const labels = {
    certificates_generate: "Certificate generation",
    certificates_send: "Certificate delivery",
    passes_generate: "Rider pass generation",
    event_update_email: "Participant email broadcast",
    volunteer_bulk_upload: "Volunteer roster import",
    finance_export: "Finance report export",
  };
  return labels[type] || String(type || "Background task").replaceAll("_", " ");
}

const MetricCard = memo(function MetricCard({ item, index, onNavigate }) {
  const Icon = item.icon;
  return (
    <motion.button
      type="button"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, delay: index * 0.035 }}
      onClick={() => item.onClick ? item.onClick() : onNavigate(item.tab)}
      className="ops-metric-card"
    >
      <div className="ops-metric-label"><span>{item.label}</span><Icon size={17} aria-hidden="true" /></div>
      <p className="ops-metric-value">{item.value == null ? "—" : Number(item.value).toLocaleString("en-IN")}</p>
      <div className="ops-metric-detail"><span>{item.description}</span><ArrowUpRight size={16} aria-hidden="true" /></div>
    </motion.button>
  );
});

function ActivityIcon({ kind, status }) {
  const failed = status === "failed";
  const Icon = failed ? AlertTriangle : kind === "registration" ? Bike : kind === "partner" ? Building2 : kind === "vendor" ? Store : Activity;
  const color = failed ? "bg-rose-50 text-rose-700" : kind === "registration" ? "bg-[#deecf9] text-[#005a9e]" : kind === "job" ? "bg-slate-100 text-slate-700" : "bg-emerald-50 text-emerald-700";
  return <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${color}`}><Icon className="h-4 w-4" /></span>;
}

const ActivityRow = memo(function ActivityRow({ item }) {
  return (
    <li className="flex min-w-0 items-center gap-3 py-3 first:pt-0 last:pb-0">
      <ActivityIcon kind={item.kind} status={item.status} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate text-sm font-semibold text-slate-900">{item.onOpen?<button type="button" aria-label={`Open ${item.description}`} onClick={item.onOpen} className="rounded text-left text-blue-800 underline decoration-blue-200 underline-offset-2 focus-visible:ring-2 focus-visible:ring-blue-600">{item.title}</button>:item.title}</p>
          {item.status && <StatusBadge status={item.status} size="xs" />}
        </div>
        <p className="mt-0.5 truncate text-xs text-slate-500">{item.description}</p>
        {item.error && <p className="mt-1 line-clamp-2 text-xs text-rose-700">{item.error}</p>}
      </div>
      <time className="shrink-0 text-[11px] text-slate-400" dateTime={item.timestamp || undefined} title={item.timestamp ? new Date(item.timestamp).toLocaleString("en-IN") : undefined}>
        {formatRelativeTime(item.timestamp)}
      </time>
    </li>
  );
});

function RouteDemand({ routes = {}, total = 0, onNavigate }) {
  const entries = Object.entries(routes).sort((a, b) => Number(b[1]) - Number(a[1]));
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#0078d4]">Participation</p>
          <h2 className="mt-1 text-base font-bold text-slate-900">Ride category demand</h2>
        </div>
        <button type="button" onClick={() => onNavigate("riders")} className="inline-flex items-center gap-1 text-xs font-semibold text-[#0067b8] hover:text-[#004578]">
          Participants <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>
      {entries.length === 0 ? (
        <p className="py-7 text-center text-sm text-slate-500">Registration data will appear here.</p>
      ) : (
        <div className="mt-5 space-y-4">
          {entries.slice(0, 5).map(([name, count]) => {
            const percent = total ? Math.round((Number(count) / total) * 100) : 0;
            return (
              <div key={name}>
                <div className="mb-1.5 flex items-center justify-between gap-3 text-xs">
                  <span className="truncate font-medium text-slate-700">{name}</span>
                  <span className="shrink-0 font-semibold text-slate-900">{Number(count).toLocaleString("en-IN")} <span className="font-normal text-slate-400">· {percent}%</span></span>
                </div>
                <Progress value={percent} className="h-2 bg-slate-100" />
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function OverviewTab({ analytics = {}, riders = [], lastEvent, onNavigate, onRefresh, lastSyncedAt }) {
  const accessToken = useAppSelector((state) => state.auth?.accessToken);
  const recentRegistrations = useMemo(() => [...riders].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 5), [riders]);
  const [jobHistoryLoaded, setJobHistoryLoaded] = useState(false);
  const [jobHistoryLoading, setJobHistoryLoading] = useState(false);
  const tokenRef = useRef(accessToken); tokenRef.current = accessToken;
  const [recentPartners, setRecentPartners] = useState([]);
  const [recentVendors, setRecentVendors] = useState([]);
  const [recentJobs, setRecentJobs] = useState([]);
  const [failedJobs, setFailedJobs] = useState([]);
  const [activityLoading, setActivityLoading] = useState(true);
  const [activityError, setActivityError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const loadActivity = useCallback(async (event) => {
    const token = tokenRef.current;
    if (!token) return;
    const domains = refreshDomains(event);
    const results = await Promise.allSettled([
      domains.partners ? adminRequest('/partner-applications?limit=5', token) : Promise.resolve(null),
      domains.vendors ? adminRequest('/vendor-applications?limit=5', token) : Promise.resolve(null),
    ]);
    if (token !== tokenRef.current) return;
    if (results[0].status === 'fulfilled' && results[0].value) setRecentPartners(results[0].value);
    if (results[1].status === 'fulfilled' && results[1].value) setRecentVendors(results[1].value);
    setActivityError(results.some((result) => result.status === 'rejected'));
    setActivityLoading(false);
  }, []);

  const loadJobHistory = useCallback(async () => {
    const token = tokenRef.current;
    if (!token) return;
    setJobHistoryLoading(true);
    try {
      const [recent, failed] = await Promise.all([
        fetchAdminJobs(token, { limit: 8 }), fetchAdminJobs(token, { limit: 25, status: 'failed' }),
      ]);
      if (token !== tokenRef.current) return;
      setRecentJobs(recent.jobs || []); setFailedJobs(failed.jobs || []); setJobHistoryLoaded(true);
    } catch { setActivityError(true); }
    finally { setJobHistoryLoading(false); }
  }, []);

  const signedIn = Boolean(accessToken);
  useEffect(() => { if (signedIn) void loadActivity(); }, [signedIn, loadActivity]);
  useEffect(() => { if (lastEvent) void loadActivity(lastEvent); }, [lastEvent, loadActivity]);
  useEffect(() => {
    const onJobs = ({ detail: event }) => {
      if (event?.type !== 'jobs') return;
      // Current events update local task summaries; old history is never automatically fetched.
      if (['failed', 'completed', 'cancelled'].includes(event.action)) {
        const job = { ...event.data, id: event.id, status: event.action, updated_at: new Date().toISOString() };
        setRecentJobs((previous) => [job, ...previous.filter((item) => item.id !== job.id)].slice(0, 8));
        setFailedJobs((previous) => event.action === 'failed' ? [job, ...previous.filter((item) => item.id !== job.id)].slice(0, 25) : previous.filter((item) => item.id !== job.id));
      }
    };
    window.addEventListener('nv:admin-sync', onJobs);
    return () => window.removeEventListener('nv:admin-sync', onJobs);
  }, []);

  const refreshOverview = async () => {
    setRefreshing(true);
    try { await onRefresh?.(); }
    finally { setRefreshing(false); }
  };

  const totalRiders = Number(analytics.total_registrations || 0);
  const checkedInRiders = Number(analytics.checked_in_registrations || 0);
  const approvedRiders = Number(analytics.approved_registrations || 0) + checkedInRiders;
  const pendingRiders = Number(analytics.registrations_by_status?.pending || 0);
  const partnerTotal = countStatuses(analytics.partners || []);
  const vendorTotal = countStatuses(analytics.vendors || []);
  const partnersToReview = countReviewStatuses(analytics.partners || [], PARTNER_REVIEW_STATUSES);
  const vendorsToReview = countReviewStatuses(analytics.vendors || [], VENDOR_REVIEW_STATUSES);
  const failedJobCount = failedJobs.length;

  const registrationDay=analytics.registration_day || indiaDay();
  const metrics = [
    { label: "Participants", value: totalRiders, description: "All participant records · open full directory", icon: Users, iconColor: "bg-[#deecf9] text-[#005a9e]", tab: "riders" },
    {label:"Registered today",value:Number(analytics.registrations_today || 0),description:"Created today · includes unpaid checkouts · IST",icon:Users,tab:"riders",onClick:()=>onNavigate("riders",{kind:"registered_today",day:registrationDay})},
    {label:"Confirmed today",value:Number(analytics.confirmed_today || 0),description:"Payment verified today · confirmed entries · IST",icon:CheckCircle2,tab:"riders",onClick:()=>onNavigate("riders",{kind:"confirmed_today",day:registrationDay})},
    { label: "Partner applications", value: partnerTotal, description: `${partnersToReview} in review pipeline`, icon: Building2, iconColor: "bg-emerald-50 text-emerald-700", tab: "partners" },
    { label: "Vendor applications", value: vendorTotal, description: `${vendorsToReview} awaiting review`, icon: Store, iconColor: "bg-violet-50 text-violet-700", tab: "vendors" },
    { label: "Recent job failures", value: jobHistoryLoaded || failedJobCount ? failedJobCount : null, description: jobHistoryLoaded ? "Up to 25 recent failures · click to refresh" : "Click to load task history", onClick: loadJobHistory, icon: failedJobCount ? AlertTriangle : CheckCircle2, iconColor: failedJobCount ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700", tab: "overview" },
  ];

  const activity = useMemo(() => [
    ...recentRegistrations.map((record) => ({
      id: `registration-${record.id}`, kind: "registration", title: "New participant registration",
      onOpen:()=>onNavigate("riders",{participantId:record.id}),
      description: [record.full_name, record.ride_category].filter(Boolean).join(" · "),
      status: record.payment_status || record.status, timestamp: record.created_at,
    })),
    ...recentPartners.map((record) => ({
      id: `partner-${record.id}`, kind: "partner", title: "New partner application",
      description: [record.company_name, record.application_number].filter(Boolean).join(" · "),
      status: record.status, timestamp: record.created_at,
    })),
    ...recentVendors.map((record) => ({
      id: `vendor-${record.id}`, kind: "vendor", title: "New vendor application",
      description: [record.business_name, record.application_number].filter(Boolean).join(" · "),
      status: record.status, timestamp: record.created_at,
    })),
    ...recentJobs.map((job) => ({
      id: `job-${job.id}`, kind: "job", title: friendlyJobName(job.type),
      description: job.error_message ? "Task failed; inspect the error details" : `Background task ${job.status || "updated"}`,
      error: job.status === "failed" ? job.error_message : null,
      status: job.status, timestamp: job.updated_at || job.created_at,
    })),
  ].filter((item) => item.timestamp).sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)).slice(0, 7), [recentRegistrations, recentPartners, recentVendors, recentJobs,onNavigate]);

  const attention = [
    { id: "riders", label: "Participant registrations awaiting payment or review", count: pendingRiders, tab: "riders" },
    { id: "partners", label: "Partner applications to review", count: partnersToReview, tab: "partners" },
    { id: "vendors", label: "Vendor applications to review", count: vendorsToReview, tab: "vendors" },
    { id: "jobs", label: "Recent background job failures", count: failedJobCount, tab: null },
  ].filter((item) => item.count > 0);

  return (
    <div className="ops-overview space-y-5 sm:space-y-6">
      <header className="ops-page-heading flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#0078d4]">Event workspace</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">Event overview</h1>
          <p className="mt-1 text-sm text-slate-500">Monitor registrations, review applications and keep event-day preparations moving.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-slate-500">{lastSyncedAt ? `Updated ${formatRelativeTime(lastSyncedAt)}` : "Admin workspace"}</span>
          <button type="button" onClick={refreshOverview} disabled={refreshing} className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 shadow-xs transition hover:border-[#0078d4] hover:text-[#005a9e] disabled:opacity-60">
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} /> Refresh
          </button>
        </div>
      </header>

      <div className="ops-quick-actions" aria-label="Common tasks">
        <button type="button" onClick={() => onNavigate("riders")}><Users size={17} /><span>Manage participants</span><ArrowRight size={15} /></button>
        <button type="button" onClick={() => onNavigate("partners")}><Building2 size={17} /><span>Review partners</span><ArrowRight size={15} /></button>
        <button type="button" onClick={() => onNavigate("settings")}><span className="ops-action-dot" /><span>Manage event website</span><ArrowRight size={15} /></button>
      </div>

      <section aria-label="Event overview metrics" className="ops-metric-grid ops-registration-metrics">
        {metrics.map((item, index) => <MetricCard key={item.label} item={item} index={index} onNavigate={onNavigate} />)}
      </section>

      <section className="grid gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(300px,0.85fr)]">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#0078d4]">Latest updates</p>
              <h2 className="mt-1 text-base font-bold text-slate-900">Activity feed</h2>
            </div>
            <button type="button" onClick={loadJobHistory} disabled={jobHistoryLoading} className="ops-history-button">{jobHistoryLoading ? "Loading tasks…" : "Load task history"}</button>
          </div>
          {activityLoading ? (
            <div className="space-y-4 py-5" aria-label="Loading activity"><div className="h-10 animate-pulse rounded-lg bg-slate-100" /><div className="h-10 animate-pulse rounded-lg bg-slate-100" /><div className="h-10 animate-pulse rounded-lg bg-slate-100" /></div>
          ) : activity.length === 0 ? (
            <div className="py-9 text-center">
              <CheckCircle2 className="mx-auto h-7 w-7 text-emerald-600" />
              <p className="mt-2 text-sm font-semibold text-slate-800">No recent activity yet</p>
              <p className="mt-1 text-xs text-slate-500">New registrations, applications, and background tasks will appear here.</p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">{activity.map((item) => <ActivityRow key={item.id} item={item} />)}</ul>
          )}
          {activityError && <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Some activity sources could not be refreshed. Use Refresh to try again.</p>}
        </div>

        <aside className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6" aria-labelledby="overview-attention-title">
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">Action queue</p>
              <h2 id="overview-attention-title" className="mt-1 text-base font-bold text-slate-900">Needs attention</h2>
            </div>
            {attention.length > 0 && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900">{attention.length}</span>}
          </div>
          {attention.length === 0 ? (
            <div className="py-9 text-center">
              <CheckCircle2 className="mx-auto h-7 w-7 text-emerald-600" />
              <p className="mt-2 text-sm font-semibold text-slate-800">You’re all caught up</p>
              <p className="mt-1 text-xs text-slate-500">{jobHistoryLoaded ? "No pending reviews or recent job failures." : "No pending reviews. Load task history to check background tasks."}</p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {attention.map((item) => (
                <li key={item.id}>
                  <button type="button" onClick={() => item.tab && onNavigate(item.tab,item.id==='riders'?{kind:'pending'}:{})} className="flex w-full items-center gap-3 py-3 text-left first:pt-4 last:pb-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0078d4]">
                    <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${item.id === "jobs" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700"}`}>
                      {item.id === "jobs" ? <AlertTriangle className="h-4 w-4" /> : <Clock3 className="h-4 w-4" />}
                    </span>
                    <span className="min-w-0 flex-1 text-xs font-medium leading-5 text-slate-700">{item.label}</span>
                    <span className="text-sm font-bold text-slate-900">{item.count}</span>
                    {item.tab && <ArrowRight className="h-3.5 w-3.5 text-slate-400" />}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <RouteDemand routes={analytics.registrations_by_route || {}} total={totalRiders} onNavigate={onNavigate} />
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">Event snapshot</p>
              <h2 className="mt-1 text-base font-bold text-slate-900">Operations at a glance</h2>
            </div>
            <Award className="h-4 w-4 text-[#0078d4]" />
          </div>
          <div className="mt-5 grid grid-cols-2 gap-3">
            <button type="button" onClick={() => onNavigate("riders")} className="rounded-xl bg-slate-50 p-3 text-left hover:bg-[#eff6fc]">
              <span className="text-[11px] text-slate-500">Paid / approved riders</span>
              <span className="mt-1 block text-xl font-bold text-slate-900">{approvedRiders.toLocaleString("en-IN")}</span>
            </button>
            <button type="button" onClick={() => onNavigate("riders")} className="rounded-xl bg-slate-50 p-3 text-left hover:bg-[#eff6fc]">
              <span className="text-[11px] text-slate-500">Checked in</span>
              <span className="mt-1 block text-xl font-bold text-slate-900">{checkedInRiders.toLocaleString("en-IN")}</span>
            </button>
            <button type="button" onClick={() => onNavigate("delegations")} className="rounded-xl bg-slate-50 p-3 text-left hover:bg-[#eff6fc]">
              <span className="text-[11px] text-slate-500">Delegation groups</span>
              <span className="mt-1 block text-xl font-bold text-slate-900">{Number(analytics.delegation_count || 0).toLocaleString("en-IN")}</span>
            </button>
            <button type="button" onClick={() => onNavigate("offers")} className="rounded-xl bg-slate-50 p-3 text-left hover:bg-[#eff6fc]">
              <span className="text-[11px] text-slate-500">Active offers</span>
              <span className="mt-1 block text-xl font-bold text-slate-900">{Number(analytics.active_offers || 0).toLocaleString("en-IN")}</span>
            </button>
          </div>
          <button type="button" onClick={() => onNavigate("finance")} className="mt-4 flex w-full items-center justify-between rounded-xl border border-[#c7e0f4] bg-[#eff6fc] px-3.5 py-3 text-left transition hover:bg-[#deecf9]">
            <span><span className="block text-xs font-semibold text-[#005a9e]">Open finance workspace</span><span className="mt-0.5 block text-[11px] text-slate-600">Review the current budget and finance model</span></span>
            <ArrowRight className="h-4 w-4 text-[#0078d4]" />
          </button>
        </div>
      </section>

      <details className="group">
        <summary className="flex cursor-pointer list-none items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-800 shadow-xs marker:hidden hover:border-[#0078d4]/40">
          Event assistant brief
          <span className="text-xs font-medium text-[#0067b8] group-open:hidden">Generate when needed</span>
          <span className="hidden text-xs font-medium text-slate-500 group-open:inline">Collapse</span>
        </summary>
        <div className="mt-3"><AiInsightsPanel /></div>
      </details>
    </div>
  );
}

export default OverviewTab;
