import React from "react";
import { TrendingUp, TrendingDown, Target, Calculator, FileText, Download } from "lucide-react";
import { RIDE_OPTIONS } from "../../cyclothon/constants";
import { FINANCE_CATEGORY_COLORS, FinanceCardBreakdown } from "./FinanceCardBreakdown";

export function FinanceKpiHeader({
  summary,
  categoryBreakdown = {},
  onOpenSimulator,
  onOpenAuditReport,
  onDownloadExcel,
  downloadingExcel,
}) {
  const isProfitable = summary.netProfit >= 0;
  const breakEvenAvailable = Number.isFinite(summary.breakEvenRiders);
  const formatINR = (value) => `₹${Math.round(Number(value) || 0).toLocaleString("en-IN")}`;
  const registrationRows = RIDE_OPTIONS.map((ride, index) => {
    const category = categoryBreakdown[ride.distance] || {};
    return {
      label: ride.distance,
      value: `${Number(category.count) || 0} riders · ${formatINR((Number(category.collectedPaise) || 0) / 100)}`,
      color: FINANCE_CATEGORY_COLORS[index % FINANCE_CATEGORY_COLORS.length],
    };
  });
  const revenueRows = [
    ...registrationRows,
    { label: "Confirmed sponsorships", value: formatINR(summary.sponsorRevenue), color: "#059669" },
    { label: "Confirmed vendors", value: formatINR(summary.vendorRevenue), color: "#7c3aed" },
    { label: "Confirmed delegations", value: formatINR(summary.delegationRevenue), color: "#ea580c" },
  ];
  const expenseRows = (summary.expense_categories || []).map((category, index) => ({
    label: category.title,
    value: formatINR(summary.categoryExpenses?.[category.id]),
    color: FINANCE_CATEGORY_COLORS[index % FINANCE_CATEGORY_COLORS.length],
  }));
  const netPositionRows = [
    ...registrationRows,
    { label: "Confirmed sponsorships", value: formatINR(summary.sponsorRevenue), color: "#059669" },
    { label: "Confirmed vendors", value: formatINR(summary.vendorRevenue), color: "#7c3aed" },
    { label: "Confirmed delegations", value: formatINR(summary.delegationRevenue), color: "#ea580c" },
    ...expenseRows.map((row) => ({ ...row, label: `Expense · ${row.label}` })),
  ];
  const contributionPerRider = summary.avgTicket - summary.variableCostPerRider;

  return (
    <div className="space-y-4">
      {/* ACTION TOOLBAR STRIP */}
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900">
            Event Finance Overview
          </h2>
          <p className="text-sm font-medium text-slate-600 mt-1">
            Track paid registrations, confirmed commercial income, and planned event expenses.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onDownloadExcel}
            disabled={downloadingExcel}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 text-xs font-bold shadow-xs transition disabled:opacity-50"
            title="Download a workbook of current finance records"
            aria-label="Export finance workbook"
          >
            <Download className="h-4 w-4 text-white" />
            <span>{downloadingExcel ? "Exporting…" : "Export Workbook"}</span>
          </button>
          <button
            type="button"
            onClick={onOpenAuditReport}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#c7e0f4] bg-[#deecf9] hover:bg-blue-100 text-[#005a9e] px-3.5 py-2 text-xs font-bold shadow-xs transition"
            title="Open printable management finance summary"
            aria-label="Open management finance summary"
          >
            <FileText className="h-4 w-4 text-[#0078d4]" />
            <span>Finance Summary</span>
          </button>
          <button
            type="button"
            onClick={onOpenSimulator}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 shadow-xs transition"
            aria-label="Open What-If Scenario Simulator"
          >
            <Calculator className="h-4 w-4 text-slate-600" />
            <span>Simulator</span>
          </button>
        </div>
      </div>

      {/* 4 PRIMARY METRIC TILES */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* CARD 1: GROSS REVENUE */}
        <div className="group relative rounded-2xl border border-emerald-200 bg-white p-5 shadow-xs hover:border-emerald-300 transition">
          <div className="flex items-center justify-between text-emerald-950">
            <div className="flex items-center gap-1"><span className="text-xs font-extrabold tracking-wider uppercase font-mono">TRACKED REVENUE</span><FinanceCardBreakdown label="Tracked revenue" rows={revenueRows} total={{ label: "Tracked revenue", value: formatINR(summary.grossRevenue) }} note="Only paid registrations and confirmed commercial entries are counted." /></div>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-white shadow-xs">
              <TrendingUp className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl sm:text-3xl font-black tracking-tight text-slate-900 font-mono">
            ₹{summary.grossRevenue.toLocaleString("en-IN")}
          </p>
          <p className="mt-2 text-xs font-semibold text-slate-600 leading-normal">
            Paid tickets + ₹{(summary.sponsorRevenue + summary.vendorRevenue + summary.delegationRevenue).toLocaleString("en-IN")} marked confirmed
          </p>
        </div>

        {/* CARD 2: GROSS EXPENSES */}
        <div className="group relative rounded-2xl border border-rose-200 bg-white p-5 shadow-xs hover:border-rose-300 transition">
          <div className="flex items-center justify-between text-rose-950">
            <div className="flex items-center gap-1"><span className="text-xs font-extrabold tracking-wider uppercase font-mono">PLANNED EXPENSES</span><FinanceCardBreakdown label="Planned expenses" rows={expenseRows} total={{ label: "Expense budget", value: formatINR(summary.grossExpenses) }} note="Rows are grouped by expense category. Per-rider lines contribute their entered total budget." /></div>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-600 text-white shadow-xs">
              <TrendingDown className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl sm:text-3xl font-black tracking-tight text-slate-900 font-mono">
            ₹{summary.grossExpenses.toLocaleString("en-IN")}
          </p>
          <p className="mt-2 text-xs font-semibold text-slate-600 leading-normal">
            Prize pool, route security, media & logistics
          </p>
        </div>

        {/* CARD 3: NET SURPLUS / PROFIT */}
        <div
          className={`group relative rounded-2xl border p-5 shadow-xs transition bg-white ${
            isProfitable
              ? "border-emerald-200 hover:border-emerald-300"
              : "border-rose-200 hover:border-rose-300"
          }`}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1"><span
              className={`text-xs font-extrabold tracking-wider uppercase font-mono ${
                isProfitable ? "text-emerald-950" : "text-rose-950"
              }`}
            >
              MODELED NET POSITION
            </span><FinanceCardBreakdown label="Modeled net position" rows={netPositionRows} total={{ label: "Net position", value: `${summary.netProfit >= 0 ? "+" : "−"}${formatINR(Math.abs(summary.netProfit))}` }} note="Tracked inflows minus planned expenses. The margin percentage is net position divided by tracked revenue." /></div>
            <span
              className={`rounded-md px-2.5 py-0.5 text-xs font-black font-mono shadow-2xs ${
                isProfitable ? "bg-emerald-700 text-white" : "bg-rose-700 text-white"
              }`}
            >
              {summary.profitMargin}%
            </span>
          </div>
          <p
            className={`mt-3 text-2xl sm:text-3xl font-black tracking-tight font-mono ${
              isProfitable ? "text-emerald-800" : "text-rose-800"
            }`}
          >
            {isProfitable ? "+" : ""}₹{summary.netProfit.toLocaleString("en-IN")}
          </p>
          <p className="mt-2 text-xs font-bold text-slate-800 leading-normal">
            {isProfitable ? "Tracked revenue exceeds planned expenses" : "Modeled funding gap — review assumptions"}
          </p>
        </div>

        {/* CARD 4: UNIT ECONOMICS & BREAK-EVEN */}
        <div className="group relative rounded-2xl border border-blue-200 bg-white p-5 shadow-xs hover:border-[#0078d4] transition">
          <div className="flex items-center justify-between text-slate-900">
            <div className="flex items-center gap-1"><span className="text-xs font-extrabold tracking-wider uppercase font-mono">BREAK-EVEN TARGET</span><FinanceCardBreakdown label="Break-even target" rows={[
              { label: "Average ticket fee", value: formatINR(summary.avgTicket), color: "#0078d4" },
              { label: "Variable cost per rider", value: `−${formatINR(summary.variableCostPerRider)}`, color: "#ea580c" },
              { label: "Contribution per rider", value: formatINR(contributionPerRider), color: "#059669" },
              { label: "Fixed expenses", value: formatINR(summary.fixedExpenses), color: "#db2777" },
              { label: "Confirmed commercial offset", value: `−${formatINR(summary.confirmedCommercialRevenue)}`, color: "#7c3aed" },
              { label: "Paid riders needed", value: !breakEvenAvailable ? "Not calculable" : summary.breakEvenRiders === 0 ? "Already covered" : summary.breakEvenRiders.toLocaleString("en-IN"), color: "#0f766e" },
            ]} note="Target = uncovered fixed expenses ÷ contribution per rider, rounded up. Actual average paid fee is used when available; otherwise the planned average fee is used." /></div>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0078d4] text-white shadow-xs">
              <Target className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl sm:text-3xl font-black tracking-tight text-slate-900 font-mono">
            {!breakEvenAvailable
              ? "Set assumptions"
              : summary.breakEvenRiders === 0
                ? (summary.fixedExpenses > 0 ? "Covered" : "No fixed cost")
                : summary.breakEvenRiders}{" "}
            <span className="text-sm font-bold text-slate-600">
              {!breakEvenAvailable
                ? "to calculate"
                : summary.breakEvenRiders === 0
                ? (summary.fixedExpenses > 0 ? "by commercial offsets" : "target")
                : "paid riders needed"}
            </span>
          </p>
          <div className="mt-2 flex items-center justify-between text-xs font-bold text-slate-800">
            <span>Avg Fee: ₹{summary.avgTicket}</span>
            <span>Variable Cost/Rider: ₹{summary.variableCostPerRider}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
