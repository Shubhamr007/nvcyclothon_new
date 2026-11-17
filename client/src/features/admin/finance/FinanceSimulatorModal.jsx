import React, { useEffect, useMemo, useState } from "react";
import { X, Calculator, Target, RotateCcw } from "lucide-react";

const money = (value) => `₹${Math.round(Number(value) || 0).toLocaleString("en-IN")}`;

export function FinanceSimulatorModal({ open, onClose, summary }) {
  const [riders, setRiders] = useState(0);
  const [averageFee, setAverageFee] = useState(0);
  const [commercialRevenue, setCommercialRevenue] = useState(0);

  useEffect(() => {
    if (!open) return;
    setRiders(Number(summary.budget_plan?.expected_riders) || 0);
    setAverageFee(Number(summary.budget_plan?.average_ticket) || summary.avgTicket || 0);
    setCommercialRevenue(Number(summary.confirmedCommercialRevenue) || 0);
  }, [open, summary]);

  const simulation = useMemo(() => {
    const fixedExpenses = Math.max(0, Number(summary.fixedExpenses) || 0);
    const variableCostPerRider = Math.max(0, Number(summary.variableCostPerRider) || 0);
    const projectedRevenue = riders * averageFee + commercialRevenue;
    const projectedExpenses = fixedExpenses + riders * variableCostPerRider;
    const net = projectedRevenue - projectedExpenses;
    const contribution = averageFee - variableCostPerRider;
    const uncoveredFixed = Math.max(0, fixedExpenses - commercialRevenue);
    const breakEven = uncoveredFixed === 0 ? 0 : contribution > 0 ? Math.ceil(uncoveredFixed / contribution) : null;
    return { fixedExpenses, variableCostPerRider, projectedRevenue, projectedExpenses, net, contribution, breakEven };
  }, [riders, averageFee, commercialRevenue, summary.fixedExpenses, summary.variableCostPerRider]);

  if (!open) return null;

  const restorePlan = () => {
    setRiders(Number(summary.budget_plan?.expected_riders) || 0);
    setAverageFee(Number(summary.budget_plan?.average_ticket) || summary.avgTicket || 0);
    setCommercialRevenue(Number(summary.confirmedCommercialRevenue) || 0);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/30 p-4 backdrop-blur-sm">
      <section role="dialog" aria-modal="true" aria-labelledby="finance-simulator-title" className="w-full max-w-3xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <header className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Calculator className="h-5 w-5 text-[#0078d4]" aria-hidden="true" />
            <div>
              <h2 id="finance-simulator-title" className="font-bold text-slate-950">What-if scenario</h2>
              <p className="text-xs text-slate-600">Starts from the saved budget setup; changes here are not saved.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-200 hover:text-slate-900" aria-label="Close scenario">
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="space-y-6 p-5 sm:p-6">
          <div className="grid gap-4 md:grid-cols-3">
            <ScenarioInput label="Paid riders" value={riders} onChange={setRiders} />
            <ScenarioInput label="Average ticket fee (₹)" value={averageFee} onChange={setAverageFee} />
            <ScenarioInput label="Commercial revenue (₹)" value={commercialRevenue} onChange={setCommercialRevenue} />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
            <span>Saved fixed-cost budget: <strong>{money(simulation.fixedExpenses)}</strong></span>
            <span>Saved variable cost per rider: <strong>{money(simulation.variableCostPerRider)}</strong></span>
            <button type="button" onClick={restorePlan} className="inline-flex items-center gap-1.5 font-bold text-[#005a9e] hover:underline">
              <RotateCcw className="h-3.5 w-3.5" /> Restore saved assumptions
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <ScenarioMetric label="Projected revenue" value={money(simulation.projectedRevenue)} />
            <ScenarioMetric label="Projected expenses" value={money(simulation.projectedExpenses)} />
            <ScenarioMetric label="Projected net" value={money(simulation.net)} tone={simulation.net >= 0 ? "positive" : "negative"} />
            <ScenarioMetric label="Break-even riders" value={simulation.breakEven == null ? "Not calculable" : simulation.breakEven.toLocaleString("en-IN")} />
          </div>

          <p className="flex items-start gap-2 rounded-xl border border-[#c7e0f4] bg-[#f5faff] p-4 text-xs leading-5 text-slate-700">
            <Target className="mt-0.5 h-4 w-4 shrink-0 text-[#0078d4]" aria-hidden="true" />
            Each rider contributes {money(simulation.contribution)} toward fixed costs at these assumptions. Break-even is unavailable if average fee does not exceed variable cost per rider.
          </p>
        </div>

        <footer className="flex justify-end border-t border-slate-200 bg-slate-50 px-5 py-3.5 sm:px-6">
          <button type="button" onClick={onClose} className="rounded-lg bg-[#0078d4] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#005a9e]">Done</button>
        </footer>
      </section>
    </div>
  );
}

function ScenarioInput({ label, value, onChange }) {
  return (
    <label className="block rounded-xl border border-slate-200 p-4">
      <span className="text-xs font-bold text-slate-700">{label}</span>
      <input type="number" min="0" step="1" value={value} onChange={(event) => onChange(Math.max(0, Number(event.target.value) || 0))} className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-lg font-bold text-slate-950 focus:border-[#0078d4] focus:outline-none focus:ring-2 focus:ring-[#0078d4]/20" />
    </label>
  );
}

function ScenarioMetric({ label, value, tone }) {
  const toneClass = tone === "positive" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : tone === "negative" ? "border-rose-200 bg-rose-50 text-rose-900" : "border-slate-200 bg-white text-slate-950";
  return (
    <div className={`rounded-xl border p-4 ${toneClass}`}>
      <p className="text-xs font-semibold opacity-75">{label}</p>
      <p className="mt-1 font-mono text-lg font-black">{value}</p>
    </div>
  );
}
