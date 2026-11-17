import { useUnsavedChanges, confirmLeaveAdminDrafts } from "../hooks/useUnsavedChanges";
import { createFinanceSaveQueue } from "../finance/saveQueue";
import React, { useState, useMemo, useEffect, useCallback, useRef } from "react";
import { Save, Check, RefreshCw, AlertCircle } from "lucide-react";
import { adminRequest, adminDownload } from "../../../api/http";
import { useAppSelector } from "../../../store/hooks";
import {
  DEFAULT_SPONSORSHIPS,
  DEFAULT_VENDORS,
  DEFAULT_DELEGATIONS_REVENUE,
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_BUDGET_PLAN,
  computeFinancialSummary,
} from "../finance/financeUtils";
import { FinanceBudgetSetup } from "../finance/FinanceBudgetSetup";
import { FinanceCapacityOverview, FinanceRegistrationManagement } from "../finance/FinanceRegistrationManagement";
import { FinanceKpiHeader } from "../finance/FinanceKpiHeader";
import { FinanceSimulatorModal } from "../finance/FinanceSimulatorModal";
import { FinanceAuditReportModal } from "../finance/FinanceAuditReportModal";
import { FinanceTrustBar } from "../finance/FinanceTrustBar";
import { RevenueSourcesChart } from "../finance/charts/RevenueSourcesChart";
import { DonutChart } from "../finance/charts/DonutChart";
import { SemiCircleGauge } from "../finance/charts/SemiCircleGauge";
import { DualBarChart } from "../finance/charts/DualBarChart";

export function FinanceTab({ riders: propRiders, onTriggerAiPrompt }) {
  const accessToken = useAppSelector((state) => state.auth?.accessToken);
  const [riders, setRiders] = useState(propRiders || []);
  const [sponsorships, setSponsorships] = useState(DEFAULT_SPONSORSHIPS);
  const [vendors, setVendors] = useState(DEFAULT_VENDORS);
  const [delegations, setDelegations] = useState(DEFAULT_DELEGATIONS_REVENUE);
  const [expenseCategories, setExpenseCategories] = useState(DEFAULT_EXPENSE_CATEGORIES);
  const [budgetPlan, setBudgetPlan] = useState(DEFAULT_BUDGET_PLAN);
  const [financeView, setFinanceView] = useState("setup");
  const [backendSummary, setBackendSummary] = useState(null);
  const [financeLoadStatus, setFinanceLoadStatus] = useState("loading");

  const tokenRef = useRef(accessToken);
  tokenRef.current = accessToken;
  const savedSnapshot = useRef(null);
  const saveQueue = useRef(null);
  if (!saveQueue.current) saveQueue.current = createFinanceSaveQueue((payload, revision) =>
    adminRequest("/finance/budget", tokenRef.current, {
      method:"PUT", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({...payload,expected_updated_at:revision}),
    }));

  const [saving, setSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState("idle");
  const [saveError, setSaveError] = useState("");
  const isLoadedRef = useRef(false);
  const autoSaveTimerRef = useRef(null);
  const [feedback, setFeedback] = useState("");
  const [simulatorOpen, setSimulatorOpen] = useState(false);
  const [auditReportOpen, setAuditReportOpen] = useState(false);
  const [downloadingExcel, setDownloadingExcel] = useState(false);
  const [completingSetup, setCompletingSetup] = useState(false);

  useUnsavedChanges(isLoadedRef.current && JSON.stringify({sponsorships,vendors,delegations,expense_categories:expenseCategories,budget_plan:budgetPlan}) !== savedSnapshot.current);

  const markSetupForReview = (setter) => (nextValue) => {
    setter(nextValue);
    setBudgetPlan((current) => current.setup_complete
      ? { ...current, setup_complete: false }
      : current);
  };

  useEffect(() => {
    if (propRiders) setRiders(propRiders);
  }, [propRiders]);

  // Load consolidated backend data
  const loadFinanceData = useCallback(async () => {
    if (!tokenRef.current) {
      isLoadedRef.current = false;
      setFinanceLoadStatus("error");
      return;
    }
    setFinanceLoadStatus("loading");
    try {
      const data = await adminRequest("/finance/summary", tokenRef.current);
      if (!data) throw new Error("Finance summary was empty");
      setBackendSummary(data);
      saveQueue.current.reset(data.updated_at);
      const savedPlan = { ...DEFAULT_BUDGET_PLAN, ...(data.budget_plan || {}) };
      setBudgetPlan(savedPlan);
      setFinanceView(savedPlan.setup_complete ? "overview" : "setup");
      if (Array.isArray(data.sponsorships)) setSponsorships(data.sponsorships);
      if (Array.isArray(data.vendors)) setVendors(data.vendors);
      if (Array.isArray(data.delegations)) setDelegations(data.delegations);
      if (Array.isArray(data.expense_categories)) setExpenseCategories(data.expense_categories);
      savedSnapshot.current = JSON.stringify({sponsorships:data.sponsorships, vendors:data.vendors, delegations:data.delegations, expense_categories:data.expense_categories, budget_plan:savedPlan});
      isLoadedRef.current = true;
      setFinanceLoadStatus("ready");
    } catch {
      isLoadedRef.current = false;
      setFinanceLoadStatus("error");
    }
  }, []);

  useEffect(() => {
    void loadFinanceData();
  }, [loadFinanceData]);

  const persistBudget = async (payload) => {
    const updated = await saveQueue.current.save(payload);
    savedSnapshot.current = JSON.stringify(payload);
    setSaveError("");
    return updated;
  };

  // Compare with the acknowledged snapshot: loading/renewing a token never writes defaults.
  useEffect(() => {
    if (!isLoadedRef.current) return;
    const payload = {sponsorships,vendors,delegations,expense_categories:expenseCategories,budget_plan:budgetPlan};
    if (JSON.stringify(payload) === savedSnapshot.current) return;
    setSaveStatus("saving");
    const persist = () => persistBudget(payload).then(() => setSaveStatus("saved")).catch((error) => {
      setSaveError(error.message || "Could not save the budget. Your draft is still here."); setSaveStatus("error");
    });
    autoSaveTimerRef.current = setTimeout(() => { autoSaveTimerRef.current = null; void persist(); },1000);
    return () => { clearTimeout(autoSaveTimerRef.current); autoSaveTimerRef.current = null; };
  }, [sponsorships,vendors,delegations,expenseCategories,budgetPlan]);

  const handleSaveBudget = async () => {
    if (!isLoadedRef.current) return;
    clearTimeout(autoSaveTimerRef.current); autoSaveTimerRef.current = null;
    setSaving(true); setSaveStatus("saving"); setSaveError("");
    try {
      await persistBudget({sponsorships,vendors,delegations,expense_categories:expenseCategories,budget_plan:budgetPlan});
      setSaveStatus("saved"); setFeedback("Budget saved.");
    } catch (error) { setSaveError(error.message || "Could not save the budget. Your draft is still here."); setSaveStatus("error"); }
    finally { setSaving(false); }
  };

  // Download CA & Board Multi-Sheet Excel Report (.xlsx)
  const handleDownloadExcel = async () => {
    if (!accessToken) return;
    setDownloadingExcel(true);
    setFeedback("");
    try {
      const blob = await adminDownload("/finance/export-excel", accessToken);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "NV_Cyclothon_2026_Finance_Summary.xlsx";
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      a.remove();
      setFeedback("Finance summary workbook exported successfully!");
      setTimeout(() => setFeedback(""), 3500);
    } catch (err) {
      setFeedback(err.message || "Failed to download Excel report");
    } finally {
      setDownloadingExcel(false);
    }
  };

  const summary = useMemo(() => {
    return computeFinancialSummary({
      riders,
      sponsorships,
      vendors,
      delegations,
      expenseCategories,
      budgetPlan,
      basePaidCount: backendSummary?.paidCount,
      baseRegRevenue: backendSummary?.regRevenue,
    });
  }, [riders, sponsorships, vendors, delegations, expenseCategories, budgetPlan, backendSummary]);

  const expenseItems = expenseCategories.flatMap((category) => category.items || []);
  const setupChecks = [
    { id: "riders", label: "Expected rider count entered", complete: Number.isInteger(Number(budgetPlan.expected_riders)) && Number(budgetPlan.expected_riders) > 0 && Number(budgetPlan.expected_riders) <= 100_000 },
    { id: "fee", label: "Average ticket fee exceeds configured rider costs", complete: Number(budgetPlan.average_ticket) > summary.variableCostPerRider && Number(budgetPlan.average_ticket) <= 1_000_000 },
    {
      id: "expenses",
      label: "At least one expense line has a valid budget",
      complete: expenseItems.length > 0 && expenseItems.every((item) => item.label?.trim() && item.amount !== "" && item.amount != null && Number.isFinite(Number(item.amount)) && Number(item.amount) >= 0),
    },
    {
      id: "variable-costs",
      label: "At least one per-rider cost is configured",
      complete: expenseItems.some((item) => item.isVariable) && expenseItems.filter((item) => item.isVariable).every((item) => item.unitCost !== "" && item.unitCost != null && Number.isFinite(Number(item.unitCost)) && Number(item.unitCost) >= 0),
    },
  ];
  const canCompleteSetup = setupChecks.every((check) => check.complete);

  const handleCompleteSetup = async () => {
    if (!canCompleteSetup || !accessToken || !isLoadedRef.current || saveStatus === "saving") return;
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = null;
    setCompletingSetup(true);
    setSaveStatus("saving");
    setSaveError("");
    try {
      const nextPlan = { ...budgetPlan, setup_complete: true };
      const updated = await persistBudget({
        sponsorships,vendors,delegations,expense_categories:expenseCategories,budget_plan:nextPlan,
      });
      setBackendSummary(updated);
      setBudgetPlan({ ...DEFAULT_BUDGET_PLAN, ...(updated.budget_plan || nextPlan) });
      setFinanceView("overview");
      setSaveStatus("saved");
      setFeedback("Finance setup saved. You can update it anytime in Budget Setup.");
    } catch (err) {
      setSaveError(err.message || "Could not complete finance setup.");
      setSaveStatus("error");
    } finally {
      setCompletingSetup(false);
    }
  };

  const breakEvenCovered = summary.breakEvenRiders === 0;
  const breakEvenCalculable = Number.isFinite(summary.breakEvenRiders);
  const breakEvenGaugeTarget = breakEvenCovered ? 1 : (summary.breakEvenRiders || 1);
  const breakEvenGaugeValue = breakEvenCovered ? 1 : (breakEvenCalculable ? summary.paidCount : 0);
  const breakEvenGaugeLabel = breakEvenCovered
    ? (summary.fixedExpenses > 0
      ? "Fixed costs covered by confirmed commercial revenue"
      : "No fixed costs entered in the budget")
    : breakEvenCalculable
      ? `${summary.paidCount} paid riders of ${summary.breakEvenRiders} needed${summary.paidCount < summary.breakEvenRiders ? ` · ${summary.breakEvenRiders - summary.paidCount} to go` : " · target reached"}`
      : "Enter an average fee above per-rider costs to calculate break-even";

  // Transform expense categories for Donut Chart
  const donutCategories = useMemo(() => {
    return expenseCategories.map((c) => ({
      id: c.id,
      title: c.title,
      amount: summary.categoryExpenses[c.id] || 0,
      color: c.color,
    }));
  }, [expenseCategories, summary.categoryExpenses]);

  if (financeLoadStatus !== "ready") {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs">
        {financeLoadStatus === "loading" ? (
          <>
            <RefreshCw className="mx-auto h-6 w-6 animate-spin text-[#0078d4]" aria-hidden="true" />
            <p className="mt-3 font-bold text-slate-900">Loading saved finance data…</p>
          </>
        ) : (
          <>
            <AlertCircle className="mx-auto h-6 w-6 text-rose-600" aria-hidden="true" />
            <p className="mt-3 font-bold text-slate-900">Finance data could not be loaded.</p>
            <p className="mt-1 text-sm text-slate-600">The budget editor is paused so local defaults cannot overwrite saved figures.</p>
            <button type="button" onClick={() => { if (confirmLeaveAdminDrafts()) void loadFinanceData(); }} className="mt-4 rounded-lg bg-[#0078d4] px-4 py-2 text-sm font-bold text-white hover:bg-[#005a9e]">Retry loading</button>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="ops-finance space-y-6">
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div className="ops-finance-tabs flex gap-2" role="tablist" aria-label="Finance pages">
          <button type="button" role="tab" aria-selected={financeView === "overview"} disabled={!budgetPlan.setup_complete} onClick={() => setFinanceView("overview")} className={`rounded-lg px-4 py-2 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-40 ${financeView === "overview" ? "bg-[#0078d4] text-white" : "text-slate-700 hover:bg-slate-100"}`}>
            Overview
          </button>
          <button type="button" role="tab" aria-selected={financeView === "setup"} onClick={() => setFinanceView("setup")} className={`rounded-lg px-4 py-2 text-sm font-bold transition ${financeView === "setup" ? "bg-[#0078d4] text-white" : "text-slate-700 hover:bg-slate-100"}`}>
            Budget Setup
          </button>
          <button type="button" role="tab" aria-selected={financeView === "registration"} onClick={() => setFinanceView("registration")} className={`rounded-lg px-4 py-2 text-sm font-bold transition ${financeView === "registration" ? "bg-[#0078d4] text-white" : "text-slate-700 hover:bg-slate-100"}`}>
            Pricing & Capacity
          </button>
        </div>
        <p className={`px-2 text-xs font-bold ${saveStatus === "error" ? "text-rose-700" : saveStatus === "saving" ? "text-amber-700" : "text-emerald-700"}`} aria-live="polite">
          {saveStatus === "error" ? "Save failed — review the message below" : saveStatus === "saving" ? "Saving finance changes…" : "Changes auto-save"}
        </p>
      </div>

      {financeView === "registration" ? (
        <FinanceRegistrationManagement accessToken={accessToken} />
      ) : financeView === "setup" ? (
        <FinanceBudgetSetup
          summary={summary}
          budgetPlan={budgetPlan}
          setBudgetPlan={setBudgetPlan}
          sponsorships={sponsorships}
          setSponsorships={markSetupForReview(setSponsorships)}
          vendors={vendors}
          setVendors={markSetupForReview(setVendors)}
          delegations={delegations}
          setDelegations={markSetupForReview(setDelegations)}
          expenseCategories={expenseCategories}
          setExpenseCategories={markSetupForReview(setExpenseCategories)}
          setupComplete={Boolean(budgetPlan.setup_complete)}
          setupChecks={setupChecks}
          canComplete={canCompleteSetup && saveStatus !== "saving"}
          completing={completingSetup}
          onComplete={handleCompleteSetup}
          onCancel={budgetPlan.setup_complete ? () => setFinanceView("overview") : null}
        />
      ) : (
      <>
      {backendSummary?.unpricedPaidCount > 0 && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        {backendSummary.unpricedPaidCount} paid registration(s) have no valid recorded fee. Their amounts are excluded from revenue; review source payments before relying on these totals.
      </p>}
      <FinanceCapacityOverview accessToken={accessToken} />
      {/* 1. TOP FINANCIAL KPI SUMMARY & ACTION BAR */}
      <FinanceKpiHeader
        summary={summary}
        categoryBreakdown={backendSummary?.categoryBreakdown || {}}
        onOpenSimulator={() => setSimulatorOpen(true)}
        onOpenAuditReport={() => setAuditReportOpen(true)}
        onDownloadExcel={handleDownloadExcel}
        downloadingExcel={downloadingExcel}
      />

      {/* PERSISTENCE FEEDBACK BANNER */}
      {feedback && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/80 p-3 text-xs text-emerald-900 shadow-2xs">
          <div className="flex items-center gap-2">
            <Check className="h-4 w-4 text-emerald-600 shrink-0" />
            <span className="font-semibold">{feedback}</span>
          </div>
          <button type="button" onClick={() => setFeedback("")} className="text-emerald-700 hover:text-emerald-900 font-bold">
            Dismiss
          </button>
        </div>
      )}

      {/* 2. EVENT FINANCIAL GOVERNANCE & TRUST CENTER (ONE-CLICK AI) */}
      {onTriggerAiPrompt && <FinanceTrustBar onTriggerAiPrompt={onTriggerAiPrompt} />}

      {/* 3. VISUAL CHARTS & METERS GRID (100% RESPONSIVE SVG) */}
      <div className="finance-charts-grid">
        {/* Chart 1: Donut Chart - Operational Outflows */}
        <DonutChart
          categories={donutCategories}
          totalAmount={summary.grossExpenses}
          title="Operational cost distribution"
        />

        {/* Chart 2: Speedometer Gauge - Break-Even Target */}
        <SemiCircleGauge
          value={breakEvenGaugeValue}
          target={breakEvenGaugeTarget}
          label="Break-Even Progress"
          subLabel={breakEvenGaugeLabel}
          formatValue={(val) => breakEvenCovered ? "Covered" : breakEvenCalculable ? `${Math.min(Math.round((val / breakEvenGaugeTarget) * 100), 100)}%` : "Set assumptions"}
        />

        {/* Chart 3: Dual Bar Chart - Cash Inflow vs Outflow */}
        <RevenueSourcesChart summary={summary} />

        <DualBarChart
          inflowTotal={summary.grossRevenue}
          outflowTotal={summary.grossExpenses}
          comparisons={[
            { label: "Ticket Sales vs. Kits & Medals", leftVal: summary.regRevenue, rightVal: summary.categoryExpenses.logistics || 0 },
            { label: "Sponsors vs. Cash Prize Pools", leftVal: summary.sponsorRevenue, rightVal: summary.categoryExpenses.prizes || 0 },
          ]}
        />
      </div>

      {/* Persistence and manual save status */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-4 rounded-xl border border-slate-200 bg-[#faf9f6] shadow-2xs">
        <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-800 font-semibold">
          {financeLoadStatus === "loading" ? (
            <span className="inline-flex items-center gap-1.5 text-blue-900 bg-blue-100/90 border border-blue-200 px-3 py-1 rounded-full text-xs font-bold">
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#0078d4]" />
              <span>Loading saved finance budget…</span>
            </span>
          ) : financeLoadStatus === "error" ? (
            <span className="inline-flex items-center gap-1.5 text-rose-800 bg-rose-100/90 border border-rose-200 px-3 py-1 rounded-full text-xs font-bold">
              <AlertCircle className="h-3.5 w-3.5 text-rose-700" />
              <span>Saved budget did not load. Editing is paused to prevent overwriting it.</span>
              <button type="button" onClick={() => { if (confirmLeaveAdminDrafts()) void loadFinanceData(); }} className="underline underline-offset-2">Retry</button>
            </span>
          ) : saveStatus === "saving" ? (
            <span className="inline-flex items-center gap-1.5 text-amber-800 bg-amber-100/90 border border-amber-200 px-3 py-1 rounded-full text-xs font-bold">
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-amber-700" />
              <span>Saving changes to database…</span>
            </span>
          ) : saveStatus === "error" ? (
            <span className="inline-flex items-center gap-1.5 text-rose-800 bg-rose-100/90 border border-rose-200 px-3 py-1 rounded-full text-xs font-bold">
              <AlertCircle className="h-3.5 w-3.5 text-rose-700" />
              <span>{saveError || "Could not save changes. Reload the latest budget before retrying."}</span>
              <button type="button" onClick={() => { if (confirmLeaveAdminDrafts()) void loadFinanceData(); }} className="underline underline-offset-2">Reload saved budget</button>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-emerald-800 bg-emerald-100/90 border border-emerald-200 px-3 py-1 rounded-full text-xs font-bold">
              <Check className="h-3.5 w-3.5 text-emerald-700" />
              <span>Auto-Save Active — All modifications save to database in real time</span>
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={handleSaveBudget}
          disabled={saving || saveStatus === "saving" || financeLoadStatus !== "ready"}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 shadow-2xs transition disabled:opacity-50"
          title="Force immediate database checkpoint"
        >
          {saving ? <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#0078d4]" /> : <Save className="h-3.5 w-3.5 text-slate-500" />}
          <span>{saving ? "Syncing…" : "Sync Now"}</span>
        </button>
      </div>

      {/* Finance tools */}
      <FinanceSimulatorModal
        open={simulatorOpen} onClose={() => setSimulatorOpen(false)}
        summary={summary}
      />
      <FinanceAuditReportModal
        open={auditReportOpen} onClose={() => setAuditReportOpen(false)}
        summary={summary} onDownloadExcel={handleDownloadExcel} downloadingExcel={downloadingExcel}
      />
      </>
      )}
    </div>
  );
}

export default FinanceTab;
