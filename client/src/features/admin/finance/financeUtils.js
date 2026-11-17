/**
 * Financial calculation models and baseline budget defaults for NV Cyclothon.
 */

export const DEFAULT_BUDGET_PLAN = {
  expected_riders: null,
  average_ticket: null,
  setup_complete: false,
};

export const DEFAULT_SPONSORSHIPS = [];
export const DEFAULT_VENDORS = [];
export const DEFAULT_DELEGATIONS_REVENUE = [];

export const DEFAULT_EXPENSE_CATEGORIES = [
  {
    id: "prizes",
    title: "Prize Pools & Podium Awards",
    icon: "Award",
    color: "amber",
    items: [
      { id: "pz-60-1", label: "60 Km Road Challenge — 1st Place", amount: 21000 },
      { id: "pz-60-2", label: "60 Km Road Challenge — 2nd Place", amount: 10000 },
      { id: "pz-60-3", label: "60 Km Road Challenge — 3rd Place", amount: 6000 },
    ],
  },
  {
    id: "routes",
    title: "Route Clearances & Traffic Police (Grabbing Routes)",
    icon: "ShieldAlert",
    color: "blue",
    items: [],
  },
  {
    id: "media",
    title: "Media, Marketing & Production",
    icon: "Camera",
    color: "purple",
    items: [],
  },
  {
    id: "volunteers",
    title: "Volunteer Operations & Welfare",
    icon: "Users",
    color: "emerald",
    items: [],
  },
  {
    id: "logistics",
    title: "Race Logistics & Participant Kits",
    icon: "Package",
    color: "rose",
    items: [],
  },
  {
    id: "operations",
    title: "Venue Operations & Contingency Reserve",
    icon: "Settings",
    color: "slate",
    items: [],
  },
];

export function computeFinancialSummary({
  riders = [],
  sponsorships = DEFAULT_SPONSORSHIPS,
  vendors = DEFAULT_VENDORS,
  delegations = DEFAULT_DELEGATIONS_REVENUE,
  expenseCategories = DEFAULT_EXPENSE_CATEGORIES,
  budgetPlan = DEFAULT_BUDGET_PLAN,
  basePaidCount,
  baseRegRevenue,
}) {
  // 1. Inflows
  let regRevenue = typeof baseRegRevenue === "number" ? baseRegRevenue : 0;
  let paidCount = typeof basePaidCount === "number" ? basePaidCount : 0;

  if (typeof baseRegRevenue !== "number") {
    riders.forEach((r) => {
      const rawFee = r.registration_fee_paise;
      const feePaise = rawFee != null && rawFee !== '' && Number.isSafeInteger(Number(rawFee)) && Number(rawFee) >= 0 ? Number(rawFee) : 0;
      if (r.payment_status === "paid") {
        paidCount += 1;
        regRevenue += feePaise / 100;
      }
    });
  }

  const confirmedRevenue = (items) => items.reduce((sum, item) => sum + (item.confirmed ? Number(item.amount) || 0 : 0), 0);
  const plannedRevenue = (items) => items.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
  const sponsorRevenue = confirmedRevenue(sponsorships);
  const vendorRevenue = confirmedRevenue(vendors);
  const delegationRevenue = confirmedRevenue(delegations);
  const plannedCommercialRevenue = plannedRevenue(sponsorships) + plannedRevenue(vendors) + plannedRevenue(delegations);

  const grossRevenue = regRevenue + sponsorRevenue + vendorRevenue + delegationRevenue;

  // 2. Outflows
  let grossExpenses = 0;
  const categoryExpenses = {};

  expenseCategories.forEach((cat) => {
    let catTotal = 0;
    cat.items.forEach((item) => {
      catTotal += Number(item.amount) || 0;
    });
    categoryExpenses[cat.id] = catTotal;
    grossExpenses += catTotal;
  });

  // 3. Profitability & Unit Economics
  const netProfit = grossRevenue - grossExpenses;
  const profitMargin = grossRevenue > 0 ? Math.round((netProfit / grossRevenue) * 100) : 0;
  const avgTicket = paidCount > 0
    ? Math.round(regRevenue / paidCount)
    : Math.round(Number(budgetPlan.average_ticket) || 0);
  const costPerRider = paidCount > 0 ? Math.round(grossExpenses / paidCount) : 0;

  // Fixed vs Variable estimation for Break-Even:
  let totalVariableBudget = 0;
  let unitVarSum = 0;
  expenseCategories.forEach((cat) => {
    (cat.items || []).forEach((item) => {
      const uCost = Number(item.unitCost || item.variablePerRider) || 0;
      if (item.isVariable || uCost > 0) {
        unitVarSum += uCost;
        totalVariableBudget += Number(item.amount) || 0;
      }
    });
  });

  const variableCostPerRider = unitVarSum;
  // Break-even riders = uncovered fixed costs ÷ (average paid fee − variable cost).
  const fixedExpenses = Math.max(0, grossExpenses - totalVariableBudget);
  const confirmedCommercialRevenue = sponsorRevenue + vendorRevenue + delegationRevenue;
  const pipelineCommercialRevenue = Math.max(0, plannedCommercialRevenue - confirmedCommercialRevenue);
  const netFixedToCover = Math.max(0, fixedExpenses - confirmedCommercialRevenue);
  const contributionMarginPerRider = avgTicket - variableCostPerRider;
  const breakEvenRiders = netFixedToCover === 0
    ? 0
    : contributionMarginPerRider > 0
      ? Math.ceil(netFixedToCover / contributionMarginPerRider)
      : null;
  const projectedRegistrationRevenue =
    Math.max(0, Number(budgetPlan.expected_riders) || 0) * Math.max(0, Number(budgetPlan.average_ticket) || 0);

  return {
    regRevenue: Math.round(regRevenue),
    sponsorRevenue,
    vendorRevenue,
    delegationRevenue,
    confirmedCommercialRevenue,
    plannedCommercialRevenue,
    pipelineCommercialRevenue,
    grossRevenue,
    grossExpenses,
    categoryExpenses,
    netProfit,
    profitMargin,
    paidCount,
    avgTicket,
    costPerRider,
    variableCostPerRider,
    budget_plan: budgetPlan,
    projectedRegistrationRevenue,
    projectedTotalRevenue: projectedRegistrationRevenue + plannedCommercialRevenue,
    projectedNet: projectedRegistrationRevenue + plannedCommercialRevenue - grossExpenses,
    fixedExpenses,
    breakEvenRiders,
    expense_categories: expenseCategories,
    expenseCategories: expenseCategories,
  };
}
