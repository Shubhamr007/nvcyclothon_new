import { useUnsavedChanges } from "../hooks/useUnsavedChanges";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, Check, RefreshCw, Save, Users, Ticket, Gauge } from "lucide-react";
import { capacityRefreshDelay } from "../../../api/refreshPolicy";
import { refreshDomains } from "../hooks/refreshDomains";
import { adminRequest } from "../../../api/http";
import { FINANCE_CATEGORY_COLORS, FinanceCardBreakdown } from "./FinanceCardBreakdown";

const PRICE_FIELDS = [
  ["early_bird", "Early Bird fee"],
  ["regular", "Standard fee"],
  ["last_week", "Last-week fee"],
];
const toRupees = (paise) => Math.round(Number(paise || 0) / 100);
const money = (value) => `₹${Math.round(Number(value || 0)).toLocaleString("en-IN")}`;

function toEditorState(settings) {
  return {
    ...settings,
    race_categories: Object.fromEntries(Object.entries(settings.race_categories || {}).map(([name, category]) => [name, {
      ...category,
      capacity: String(category.capacity ?? ""),
      early_bird: String(toRupees(category.early_bird)),
      regular: String(toRupees(category.regular)),
      last_week: String(toRupees(category.last_week)),
    }])),
    event_capacity: String(settings.event_capacity ?? ""),
    early_bird_limit: String(settings.early_bird_limit ?? 0),
  };
}

function toApiPayload(draft) {
  return {
    event_capacity: Number(draft.event_capacity),
    early_bird_limit: Number(draft.early_bird_limit),
    early_bird_enabled: Boolean(draft.early_bird_enabled),
    race_categories: Object.fromEntries(Object.entries(draft.race_categories).map(([name, category]) => [name, {
      capacity: Number(category.capacity),
      early_bird: Math.round(Number(category.early_bird) * 100),
      regular: Math.round(Number(category.regular) * 100),
      last_week: Math.round(Number(category.last_week) * 100),
    }])),
  };
}

export function FinanceRegistrationManagement({ accessToken }) {
  const tokenRef = useRef(accessToken);
  tokenRef.current = accessToken;
  const [draft, setDraft] = useState(null);
  const [availability, setAvailability] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [savedPayload, setSavedPayload] = useState(null);

  useUnsavedChanges(Boolean(draft && savedPayload && JSON.stringify(toApiPayload(draft)) !== JSON.stringify(savedPayload)));

  const load = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError("");
    try {
      const data = await adminRequest("/finance/registration-operations", tokenRef.current);
      setDraft(toEditorState(data.settings));
      setAvailability(data.availability);
      setSavedPayload(toApiPayload(toEditorState(data.settings)));
    } catch (err) {
      setError(err.message || "Could not load pricing and capacity settings.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const updateRoot = (key, value) => setDraft((current) => ({ ...current, [key]: value }));
  const updateCategory = (name, key, value) => setDraft((current) => ({
    ...current,
    race_categories: {
      ...current.race_categories,
      [name]: { ...current.race_categories[name], [key]: value },
    },
  }));

  const validationError = useMemo(() => {
    if (!draft || !availability) return "";
    const eventCapacity = Number(draft.event_capacity);
    if (!Number.isInteger(eventCapacity) || eventCapacity < Math.max(1, availability.occupied) || eventCapacity > 100_000) {
      return `Event capacity must be a whole number between ${availability.occupied} and 100,000.`;
    }
    if (!Number.isInteger(Number(draft.early_bird_limit)) || Number(draft.early_bird_limit) < 0) {
      return "Enter a valid Early Bird quota.";
    }
    for (const [name, category] of Object.entries(draft.race_categories)) {
      const occupied = availability.categories[name]?.occupied || 0;
      const capacity = Number(category.capacity);
      if (!Number.isInteger(capacity) || capacity < Math.max(1, occupied) || capacity > eventCapacity) {
        return `${name} capacity must be between its ${occupied} occupied places and the event capacity.`;
      }
      for (const [field, label] of PRICE_FIELDS) {
        const fee = Number(category[field]);
        if (category[field] === "" || !Number.isFinite(fee) || fee < 0 || fee > 100_000) {
          return `Enter a valid ${label.toLowerCase()} for ${name}.`;
        }
      }
    }
    return "";
  }, [draft, availability]);

  const paidRows = getCapacityBreakdowns(availability).map((row) => ({
    label: row.label,
    value: `${row.paid} paid riders`,
    color: row.color,
  }));
  const holdRows = getCapacityBreakdowns(availability).map((row) => ({
    label: row.label,
    value: `${row.holds} active holds`,
    color: row.color,
  }));
  const availableRows = getCapacityBreakdowns(availability).map((row) => ({
    label: row.label,
    value: `${row.available} available · ${row.utilization}% used`,
    color: row.color,
  }));
  const pricingRows = getCapacityBreakdowns(availability).map((row) => ({
    label: row.label,
    value: `${money((row.feePaise || 0) / 100)} · ${row.priceType.replaceAll("_", " ")}`,
    color: row.color,
  }));

  const save = async (event) => {
    event.preventDefault();
    if (validationError || !draft) return;
    const nextPayload = toApiPayload(draft);
    if (JSON.stringify(nextPayload) !== JSON.stringify(savedPayload)) {
      const changedEarlyBird = draft.early_bird_enabled !== availability?.early_bird_enabled;
      const message = changedEarlyBird
        ? `This will ${draft.early_bird_enabled ? "enable" : "disable"} Early Bird pricing immediately for new registrations. Existing participant fees will not change. Continue?`
        : "Pricing or capacity changes apply to new registrations immediately. Existing participant fees will not change. Continue?";
      if (!window.confirm(message)) return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const data = await adminRequest("/finance/registration-operations", accessToken, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(toApiPayload(draft)),
      });
      setDraft(toEditorState(data.settings));
      setAvailability(data.availability);
      setSavedPayload(toApiPayload(toEditorState(data.settings)));
      setNotice("Pricing and capacity settings saved.");
      window.localStorage.setItem("nv_site_settings_updated", String(Date.now()));
      window.dispatchEvent(new CustomEvent("nv:settings-updated", { detail: data.settings }));
    } catch (err) {
      setError(err.message || "Could not save registration settings.");
      if (err.status === 409) void load();
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center"><RefreshCw className="mx-auto h-6 w-6 animate-spin text-[#0078d4]" /><p className="mt-3 text-sm font-bold text-slate-700">Loading live registration configuration…</p></div>;
  if (!draft || !availability) return <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm font-semibold text-rose-800">{error || "Registration configuration is unavailable."}<button type="button" onClick={() => void load()} className="ml-3 underline">Retry</button></div>;

  return (
    <form onSubmit={save} className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-[.16em] text-[#0078d4]">Registration operations</p>
            <h2 className="mt-2 text-2xl font-black tracking-tight text-slate-950">Pricing & rider capacity</h2>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">These are the live settings used by the public ride cards and server-side registration checkout. Existing participant fees remain unchanged.</p>
          </div>
          <button type="submit" disabled={saving || Boolean(validationError)} className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-[#0078d4] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#005a9e] disabled:cursor-not-allowed disabled:opacity-50">
            {saving ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{saving ? "Saving…" : "Save operational settings"}
          </button>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Metric icon={Users} label="Paid riders" value={availability.registered} breakdown={paidRows} total={{ label: "Paid riders", value: availability.registered }} note="Successful payments, excluding cancelled entries." />
          <Metric icon={Ticket} label="Active payment holds" value={availability.payment_holds} breakdown={holdRows} total={{ label: "Active holds", value: availability.payment_holds }} note="Unpaid payment attempts from the last 30 minutes reserve a place until they expire." />
          <Metric icon={Gauge} label="Places available" value={`${availability.available_slots} / ${availability.event_capacity}`} breakdown={availableRows} total={{ label: "Event places available", value: availability.available_slots }} note="Each category is limited by both its own cap and the remaining event-wide capacity." />
          <Metric icon={Gauge} label="Capacity utilized" value={`${availability.utilization_percent}%`} breakdown={getCapacityBreakdowns(availability).map((row) => ({ label: row.label, value: `${row.utilization}% · ${row.paid + row.holds}/${row.capacity}`, color: row.color }))} total={{ label: "Event utilization", value: `${availability.utilization_percent}% · ${availability.occupied}/${availability.event_capacity}` }} note="Occupied means paid riders plus active payment holds." />
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-7">
        <div className="flex flex-col gap-5 border-b border-slate-100 pb-5 lg:flex-row lg:items-end lg:justify-between">
          <label className="max-w-xs flex-1 text-sm font-bold text-slate-900">Total event capacity
            <input type="number" min={availability.occupied} max="100000" step="1" value={draft.event_capacity} onChange={(event) => updateRoot("event_capacity", event.target.value)} className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2.5 font-mono text-lg focus:border-[#0078d4] focus:outline-none focus:ring-2 focus:ring-[#0078d4]/20" />
            <span className="mt-1 block text-xs font-normal text-slate-500">Cannot be lowered below current paid riders and active payment holds.</span>
          </label>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <label className="text-sm font-bold text-slate-900">Early Bird quota
              <input type="number" min="0" max="100000" step="1" value={draft.early_bird_limit} onChange={(event) => updateRoot("early_bird_limit", event.target.value)} className="mt-2 block w-full rounded-lg border border-slate-300 px-3 py-2.5 font-mono text-lg focus:border-[#0078d4] focus:outline-none focus:ring-2 focus:ring-[#0078d4]/20 sm:w-40" />
            </label>
            <label className={`flex min-h-11 items-center gap-3 rounded-lg border px-3 py-2 text-sm font-bold ${draft.early_bird_enabled ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-slate-200 bg-slate-50 text-slate-700"}`}>
              <input type="checkbox" checked={Boolean(draft.early_bird_enabled)} onChange={(event) => updateRoot("early_bird_enabled", event.target.checked)} className="h-4 w-4 accent-[#0078d4]" />
              {draft.early_bird_enabled ? "Early Bird enabled" : "Early Bird disabled"}
            </label>
          </div>
        </div>
        <p className="mt-4 rounded-lg bg-[#f5faff] p-3 text-xs leading-5 text-slate-700">Early Bird applies until the paid-registration quota is reached. The configured last-week fee takes precedence during the seven days before {draft.event_date}. Payment holds reserve capacity but do not consume this pricing quota.</p>

        <div className="mt-5 space-y-4">
          {Object.entries(draft.race_categories).map(([name, category]) => {
            const live = availability.categories[name] || {};
            return (
              <div key={name} className="rounded-xl border border-slate-200 p-4 sm:p-5">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1"><span className="mr-2 inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: FINANCE_CATEGORY_COLORS[Object.keys(draft.race_categories).indexOf(name) % FINANCE_CATEGORY_COLORS.length] }} aria-hidden="true" /><h3 className="inline font-extrabold text-slate-950">{name}</h3><p className="mt-1 text-xs text-slate-500">{live.registered || 0} paid · {live.payment_holds || 0} held · {live.available_slots || 0} available · {live.utilization_percent || 0}% utilized</p><div className="mt-2 h-1.5 max-w-sm overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-[#0078d4] transition-all" style={{ width: `${live.utilization_percent || 0}%` }} /></div></div>
                  <span className={`w-fit rounded-full px-2.5 py-1 text-xs font-bold ${live.is_full ? "bg-rose-100 text-rose-800" : "bg-emerald-100 text-emerald-800"}`}>{live.is_full ? "Full / unavailable" : `${money((live.current_fee_paise || 0) / 100)} · ${String(live.price_type || "").replace("_", " ")}`}</span>
                </div>
                <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <NumberField label="Category capacity" value={category.capacity} min={live.occupied || 0} max={draft.event_capacity} onChange={(value) => updateCategory(name, "capacity", value)} />
                  {PRICE_FIELDS.map(([field, label]) => <NumberField key={field} label={`${label} (₹)`} value={category[field]} min="0" max="100000" onChange={(value) => updateCategory(name, field, value)} />)}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {(error || validationError || notice) && <div role="status" className={`flex items-start gap-2 rounded-xl border p-4 text-sm font-semibold ${error || validationError ? "border-rose-200 bg-rose-50 text-rose-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>
        {error || validationError ? <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> : <Check className="mt-0.5 h-4 w-4 shrink-0" />}{error || validationError || notice}
      </div>}
    </form>
  );
}

export function FinanceCapacityOverview({ accessToken }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true, inFlight = false, pending = false, timer;
    let current = null, failures = 0;
    const schedule = () => {
      window.clearTimeout(timer);
      if (!active || document.visibilityState === 'hidden') return;
      const delay = capacityRefreshDelay({ paymentHolds: current?.availability?.payment_holds || 0, failures });
      timer = window.setTimeout(load, delay);
    };
    const load = async () => {
      if (!active || document.visibilityState === 'hidden') return;
      if (inFlight) { pending = true; return; }
      inFlight = true;
      try {
        const result = await adminRequest('/finance/registration-operations', accessToken);
        if (active) { failures = 0; current = result; setData(result); setError(''); }
      } catch (err) { failures++; if (active) setError(err.message || 'Capacity summary unavailable.'); }
      finally {
        inFlight = false;
        if (active && pending) { pending = false; timer = window.setTimeout(load, 500); }
        else schedule();
      }
    };
    const onSync = ({ detail }) => {
      if (refreshDomains(detail).capacity) { window.clearTimeout(timer); timer = window.setTimeout(load, 500); }
    };
    const onVisible = () => { if (document.visibilityState === 'visible') void load(); else window.clearTimeout(timer); };
    void load();
    window.addEventListener('nv:admin-sync', onSync);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false; window.clearTimeout(timer);
      window.removeEventListener('nv:admin-sync', onSync);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [accessToken]);
  if (error || !data) return null;
  const { availability, settings } = data;
  const priceTypes = Object.values(availability.categories || {}).map((category) => category.price_type);
  const pricingMode = priceTypes.includes("last_week")
    ? "Last-week pricing"
    : priceTypes.includes("early_bird")
      ? `Early Bird · quota ${settings.early_bird_limit}`
      : "Standard pricing";
  const capacityRows = getCapacityBreakdowns(availability).map((row) => ({ label: row.label, value: `${row.capacity} max · ${row.paid + row.holds} occupied`, color: row.color }));
  const paidRows = getCapacityBreakdowns(availability).map((row) => ({ label: row.label, value: `${row.paid} paid`, color: row.color }));
  const holdRows = getCapacityBreakdowns(availability).map((row) => ({ label: row.label, value: `${row.holds} held`, color: row.color }));
  const availableRows = getCapacityBreakdowns(availability).map((row) => ({ label: row.label, value: `${row.available} available`, color: row.color }));
  const pricingRows = getCapacityBreakdowns(availability).map((row) => ({ label: row.label, value: `${money((row.feePaise || 0) / 100)} · ${row.priceType.replaceAll("_", " ")}`, color: row.color }));
  return (
    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5" aria-label="Registration operations summary">
      <Metric icon={Gauge} label="Event capacity" value={availability.event_capacity} breakdown={capacityRows} total={{ label: "Event capacity", value: availability.event_capacity }} note="The event-wide cap applies across every category." />
      <Metric icon={Users} label="Paid riders" value={availability.registered} breakdown={paidRows} total={{ label: "Paid riders", value: availability.registered }} note="Successful payments, excluding cancelled entries." />
      <Metric icon={Ticket} label="Active payment holds" value={availability.payment_holds} breakdown={holdRows} total={{ label: "Active holds", value: availability.payment_holds }} note="Unpaid payment attempts from the last 30 minutes temporarily reserve places." />
      <Metric icon={Gauge} label="Available places" value={availability.available_slots} breakdown={availableRows} total={{ label: "Event places available", value: availability.available_slots }} note="Category places are also constrained by remaining event capacity." />
      <Metric icon={Ticket} label="Current pricing mode" value={pricingMode} breakdown={pricingRows} note="The current server-calculated price for new registrations in each category." />
    </section>
  );
}

function Metric({ icon: Icon, label, value, breakdown = [], total, note }) {
  return <div className="group relative flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 transition hover:border-[#0078d4]/50"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-[#deecf9] text-[#0078d4]"><Icon className="h-5 w-5" /></span><div className="min-w-0 flex-1"><div className="flex items-center gap-1"><p className="text-xs font-semibold text-slate-500">{label}</p><FinanceCardBreakdown label={label} rows={breakdown} total={total} note={note} /></div><p className="mt-0.5 break-words font-mono text-lg font-black text-slate-950">{value}</p></div></div>;
}

function getCapacityBreakdowns(availability) {
  return Object.entries(availability?.categories || {}).map(([label, category], index) => ({
    label,
    capacity: Number(category.capacity) || 0,
    paid: Number(category.registered) || 0,
    holds: Number(category.payment_holds) || 0,
    available: Number(category.available_slots) || 0,
    utilization: Number(category.utilization_percent) || 0,
    feePaise: Number(category.current_fee_paise) || 0,
    priceType: String(category.price_type || "unavailable"),
    color: FINANCE_CATEGORY_COLORS[index % FINANCE_CATEGORY_COLORS.length],
  }));
}

function NumberField({ label, value, min, max, onChange }) {
  return <label className="text-xs font-bold text-slate-700">{label}<input type="number" min={min} max={max} step="1" value={value} onChange={(event) => onChange(event.target.value)} className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm font-bold text-slate-950 focus:border-[#0078d4] focus:outline-none focus:ring-2 focus:ring-[#0078d4]/20" /></label>;
}
