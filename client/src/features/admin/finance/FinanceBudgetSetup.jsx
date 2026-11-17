import React from "react";
import { CheckCircle2, Circle, ClipboardCheck, TrendingUp } from "lucide-react";
import { FinanceExpensePanel } from "./FinanceExpensePanel";
import { FinanceRevenuePanel } from "./FinanceRevenuePanel";

const formatINR = (value) => `₹${Math.round(Number(value) || 0).toLocaleString("en-IN")}`;

export function FinanceBudgetSetup({
  summary,
  budgetPlan,
  setBudgetPlan,
  sponsorships,
  setSponsorships,
  vendors,
  setVendors,
  delegations,
  setDelegations,
  expenseCategories,
  setExpenseCategories,
  setupComplete,
  setupChecks,
  canComplete,
  completing,
  onComplete,
  onCancel,
}) {
  const updatePlan = (field, value) => {
    setBudgetPlan((current) => ({ ...current, [field]: value, setup_complete: false }));
  };

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-7">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-[.16em] text-[#0078d4]">Finance setup</p>
            <h2 className="mt-2 text-2xl font-black tracking-tight text-slate-950">Build the event budget from your figures</h2>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
              Enter turnout and ticket assumptions, then add the event’s revenue commitments and expense quotes. The overview will use these saved assumptions alongside paid registrations.
            </p>
          </div>
          <span className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-bold ${setupComplete ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
            {setupComplete ? <CheckCircle2 className="h-4 w-4" /> : <Circle className="h-4 w-4" />}
            {setupComplete ? "Setup reviewed" : "Setup needs review"}
          </span>
        </div>

        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <label className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <span className="block text-sm font-bold text-slate-900">Expected paid riders</span>
            <span className="mt-1 block text-xs leading-5 text-slate-600">Your turnout estimate for the whole event.</span>
            <input
              type="number"
              min="1"
              max="100000"
              step="1"
              value={budgetPlan.expected_riders ?? ""}
              onChange={(event) => updatePlan("expected_riders", event.target.value === "" ? null : Number(event.target.value))}
              className="mt-3 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-mono text-lg font-bold text-slate-950 focus:border-[#0078d4] focus:outline-none focus:ring-2 focus:ring-[#0078d4]/20"
              placeholder="Enter expected riders"
            />
          </label>
          <label className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <span className="block text-sm font-bold text-slate-900">Planned average ticket fee</span>
            <span className="mt-1 block text-xs leading-5 text-slate-600">Average amount you expect to collect per paid rider.</span>
            <div className="mt-3 flex items-center rounded-lg border border-slate-300 bg-white focus-within:border-[#0078d4] focus-within:ring-2 focus-within:ring-[#0078d4]/20">
              <span className="pl-3 font-bold text-slate-500">₹</span>
              <input
                type="number"
                min="1"
                max="1000000"
                step="1"
                value={budgetPlan.average_ticket ?? ""}
                onChange={(event) => updatePlan("average_ticket", event.target.value === "" ? null : Number(event.target.value))}
                className="w-full rounded-lg bg-transparent px-2 py-2.5 font-mono text-lg font-bold text-slate-950 focus:outline-none"
                placeholder="Enter average fee"
              />
            </div>
          </label>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <SetupMetric label="Projected ticket revenue" value={formatINR(summary.projectedRegistrationRevenue)} />
          <SetupMetric label="Planned commercial revenue" value={formatINR(summary.plannedCommercialRevenue)} />
          <SetupMetric label="Expense budget" value={formatINR(summary.grossExpenses)} />
          <SetupMetric label="Projected net" value={formatINR(summary.projectedNet)} emphasis />
        </div>
        <p className="mt-3 flex items-start gap-2 text-xs leading-5 text-slate-600">
          <TrendingUp className="mt-0.5 h-4 w-4 shrink-0 text-[#0078d4]" aria-hidden="true" />
          Projected ticket revenue = expected paid riders × planned average fee. Commercial revenue uses all entered amounts; only entries marked confirmed count toward tracked revenue and break-even offsets.
        </p>
      </section>

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <FinanceRevenuePanel
          summary={summary}
          sponsorships={sponsorships}
          setSponsorships={setSponsorships}
          vendors={vendors}
          setVendors={setVendors}
          delegations={delegations}
          setDelegations={setDelegations}
        />
        <FinanceExpensePanel summary={summary} categories={expenseCategories} setCategories={setExpenseCategories} />
      </div>

      <section className="rounded-2xl border border-[#c7e0f4] bg-[#f5faff] p-5 sm:p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h3 className="flex items-center gap-2 font-bold text-slate-950">
              <ClipboardCheck className="h-5 w-5 text-[#0078d4]" /> Review before using the dashboard
            </h3>
            <ul className="mt-3 grid gap-2 text-xs text-slate-700 sm:grid-cols-2">
              {setupChecks.map((check) => (
                <li key={check.id} className="flex items-center gap-2">
                  {check.complete ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <Circle className="h-4 w-4 text-slate-400" />}
                  {check.label}
                </li>
              ))}
            </ul>
          </div>
          <div className="flex shrink-0 flex-col-reverse gap-2 sm:flex-row">
            {onCancel && (
              <button type="button" onClick={onCancel} className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50">
                Back to overview
              </button>
            )}
            <button
              type="button"
              disabled={!canComplete || completing}
              onClick={onComplete}
              className="rounded-lg bg-[#0078d4] px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#005a9e] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {completing ? "Saving setup…" : setupComplete ? "Save setup review" : "Complete setup & open overview"}
            </button>
          </div>
        </div>
        {!canComplete && <p className="mt-3 text-xs font-semibold text-amber-800">Complete the required assumptions and add at least one valid expense line before marking setup complete.</p>}
      </section>
    </div>
  );
}

function SetupMetric({ label, value, emphasis = false }) {
  return (
    <div className={`rounded-xl border p-4 ${emphasis ? "border-[#0078d4]/30 bg-[#deecf9]/50" : "border-slate-200 bg-white"}`}>
      <p className="text-xs font-semibold text-slate-600">{label}</p>
      <p className="mt-1 font-mono text-xl font-black text-slate-950">{value}</p>
    </div>
  );
}
