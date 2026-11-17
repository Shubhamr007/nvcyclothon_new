/**
 * Default operational budget and revenue streams for NV Cyclothon.
 */

const DEFAULT_EVENT_BUDGET = {
  budget_plan: {
    expected_riders: null,
    average_ticket: null,
    setup_complete: false,
  },
  sponsorships: [],
  vendors: [],
  delegations: [],
  expense_categories: [
    {
      id: "prizes",
      title: "Prize Pools & Podium Awards",
      color: "#f59e0b",
      items: [
        { id: "pz-60-1", label: "60 Km Road Challenge — 1st Place", amount: 21000 },
        { id: "pz-60-2", label: "60 Km Road Challenge — 2nd Place", amount: 10000 },
        { id: "pz-60-3", label: "60 Km Road Challenge — 3rd Place", amount: 6000 },
      ],
    },
    {
      id: "routes",
      title: "Route Clearances & Traffic Police (Grabbing Routes)",
      color: "#3b82f6",
      items: [],
    },
    {
      id: "media",
      title: "Media, Marketing & Production",
      color: "#a855f7",
      items: [],
    },
    {
      id: "volunteers",
      title: "Volunteer Operations & Welfare",
      color: "#10b981",
      items: [],
    },
    {
      id: "logistics",
      title: "Race Logistics & Participant Kits",
      color: "#f43f5e",
      items: [],
    },
    {
      id: "operations",
      title: "Venue Operations & Contingency Reserve",
      color: "#64748b",
      items: [],
    },
  ],
};

function calculateFinancialTotals(registrations = [], budget = DEFAULT_EVENT_BUDGET) {
  let regRevenuePaise = 0;
  let paidCount = 0;
  let pendingCount = 0;
  let pendingPaise = 0;
  let unpricedPaidCount = 0;
  const categoryBreakdown = {};

  for (const r of registrations) {
    const rawFee = r.registration_fee_paise;
    const validFee = rawFee != null && rawFee !== '' && Number.isSafeInteger(Number(rawFee)) && Number(rawFee) >= 0;
    const feePaise = validFee ? Number(rawFee) : 0;
    if (!validFee && r.payment_status === 'paid') unpricedPaidCount++;
    const cat = r.ride_category || "Standard";
    if (!categoryBreakdown[cat]) {
      categoryBreakdown[cat] = { count: 0, collectedPaise: 0 };
    }

    if (r.payment_status === "paid") {
      paidCount += 1;
      regRevenuePaise += feePaise;
      categoryBreakdown[cat].count += 1;
      categoryBreakdown[cat].collectedPaise += feePaise;
    } else {
      pendingCount += 1;
      pendingPaise += feePaise;
    }
  }

  const regRevenue = regRevenuePaise / 100;
  const pendingRevenue = pendingPaise / 100;

  const confirmedRevenue = (items) => (items || []).reduce((sum, item) => sum + (item.confirmed ? Number(item.amount) || 0 : 0), 0);
  const plannedRevenue = (items) => (items || []).reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
  const sponsorRevenue = confirmedRevenue(budget.sponsorships);
  const vendorRevenue = confirmedRevenue(budget.vendors);
  const delegationRevenue = confirmedRevenue(budget.delegations);
  const plannedCommercialRevenue = plannedRevenue(budget.sponsorships) + plannedRevenue(budget.vendors) + plannedRevenue(budget.delegations);

  const grossRevenue = regRevenue + sponsorRevenue + vendorRevenue + delegationRevenue;

  let grossExpenses = 0;
  const categoryExpenses = {};
  for (const cat of (budget.expense_categories || [])) {
    let catTotal = 0;
    for (const item of (cat.items || [])) {
      catTotal += Number(item.amount) || 0;
    }
    categoryExpenses[cat.id] = catTotal;
    grossExpenses += catTotal;
  }

  const netProfit = grossRevenue - grossExpenses;
  const profitMargin = grossRevenue > 0 ? Math.round((netProfit / grossRevenue) * 100) : 0;
  const budgetPlan = budget.budget_plan || {};
  const avgTicket = paidCount > 0
    ? Math.round(regRevenue / paidCount)
    : Math.round(Number(budgetPlan.average_ticket) || 0);
  const costPerRider = paidCount > 0 ? Math.round(grossExpenses / paidCount) : 0;

  let totalVariableBudget = 0;
  let unitVarSum = 0;
  for (const cat of (budget.expense_categories || [])) {
    for (const item of (cat.items || [])) {
      const unitCost = Number(item.unitCost ?? item.variablePerRider) || 0;
      if (item.isVariable || unitCost > 0) {
        unitVarSum += unitCost;
        totalVariableBudget += Number(item.amount) || 0;
      }
    }
  }

  const variableCostPerRider = unitVarSum;
  // Remove the budgeted variable-cost lines to estimate fixed costs, offset those
  // by confirmed commercial revenue, then divide by each paid rider's contribution.
  const fixedExpenses = Math.max(0, grossExpenses - totalVariableBudget);
  const confirmedCommercial = sponsorRevenue + vendorRevenue + delegationRevenue;
  const pipelineCommercialRevenue = Math.max(0, plannedCommercialRevenue - confirmedCommercial);
  const netFixedToCover = Math.max(0, fixedExpenses - confirmedCommercial);
  const contributionMarginPerRider = avgTicket - variableCostPerRider;
  const breakEvenRiders = netFixedToCover === 0
    ? 0
    : contributionMarginPerRider > 0
      ? Math.ceil(netFixedToCover / contributionMarginPerRider)
      : null;
  const projectedRegistrationRevenue =
    Math.max(0, Number(budgetPlan.expected_riders) || 0) * Math.max(0, Number(budgetPlan.average_ticket) || 0);

  return {
    regRevenue,
    pendingRevenue,
    regRevenuePaise,
    unpricedPaidCount,
    paidCount,
    pendingCount,
    categoryBreakdown,
    sponsorships: budget.sponsorships || [],
    vendors: budget.vendors || [],
    delegations: budget.delegations || [],
    expense_categories: budget.expense_categories || [],
    expenseCategories: budget.expense_categories || [],
    sponsorRevenue,
    vendorRevenue,
    delegationRevenue,
    confirmedCommercialRevenue: confirmedCommercial,
    plannedCommercialRevenue,
    pipelineCommercialRevenue,
    grossRevenue,
    grossExpenses,
    categoryExpenses,
    netProfit,
    profitMargin,
    avgTicket,
    costPerRider,
    variableCostPerRider,
    budget_plan: budgetPlan,
    projectedRegistrationRevenue,
    projectedTotalRevenue: projectedRegistrationRevenue + plannedCommercialRevenue,
    projectedNet: projectedRegistrationRevenue + plannedCommercialRevenue - grossExpenses,
    fixedExpenses,
    breakEvenRiders,
    updated_at: budget.updated_at || null,
  };
}

module.exports = {
  DEFAULT_EVENT_BUDGET,
  calculateFinancialTotals,
};
