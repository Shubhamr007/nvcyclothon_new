/** Approved read-only operations for the assistant. No model-generated SQL. */
const PARTICIPANT_FIELDS = [
  "id",
  "bib_number",
  "full_name",
  "ride_category",
  "status",
  "payment_status",
  "checked_in_at",
  "city",
];
const pick = (row, fields) =>
  Object.fromEntries(
    fields
      .filter((key) => row[key] !== undefined)
      .map((key) => [key, row[key]]),
  );

function planAdminQuery(query = "") {
  const q = String(query).toLowerCase();
  const domains = new Set();
  const participantTopic =
    /\b(bibs?|participants?|riders?|registrations?|registered|check[ -]?ins?|checked[ -]?in|unpaid|paid|payments?)\b/.test(
      q,
    );
  if (participantTopic) domains.add("analytics");
  const list =
    /\b(list|show|table|find|search|details|who|which)\b/.test(q) &&
    participantTopic;
  if (list) domains.add("participants");
  if (
    /\b(financ\w*|revenue|budget|expense\w*|surplus|deficit|break[ -]?even|profit|ledger)\b/.test(
      q,
    )
  )
    domains.add("finance");
  if (/\b(volunteers?|roster|shifts?)\b/.test(q)) domains.add("volunteers");
  if (/\b(partners?|sponsors?|sponsorships?)\b/.test(q))
    domains.add("partners");
  if (/\b(vendors?|stalls?)\b/.test(q)) domains.add("vendors");
  if (/\b(delegations?|vips?)\b/.test(q)) domains.add("delegations");
  if (/\b(committee|organizing|members?)\b/.test(q)) domains.add("members");
  if (
    /\b(overview|dashboard|summary|readiness)\b/.test(q) &&
    domains.size === 0
  )
    domains.add("analytics");
  const filters = { limit: 20, offset: 0 };
  const lastMatch = (regex) => [...q.matchAll(regex)].at(-1);
  const payment = lastMatch(
    /\b(unpaid|not paid|payment pending|pending payments?|paid)\b/g,
  );
  if (payment) filters.payment = payment[1] === "paid" ? "paid" : "unpaid";
  const checkin = lastMatch(
    /\b(not checked[ -]?in|pending arrivals?|not arrived|checked[ -]?in)\b/g,
  );
  if (checkin) filters.checkedIn = !/^(not |pending )/.test(checkin[1]);
  const status = lastMatch(/\b(cancelled|approved)\b/g);
  if (status) filters.status = status[1];
  const routes = {
    60: "60 Km Road Challenge",
    30: "30 Km MTB Challenge",
    10: "10 Km Green Ride",
  };
  const route = lastMatch(/\b(?:(60|30|10)\s*km|kid[ -]?o[ -]?thon)\b/g);
  if (route) filters.route = route[1] ? routes[route[1]] : "Kid-o-thon";
  const id = lastMatch(
    /\b(?:rider|participant|registration)(?:\s+id)?\s*#?\s*(\d+)\b/g,
  );
  if (id && Number(id[1]) > 0 && Number(id[1]) <= 2147483647) {
    filters.id = Number(id[1]);
    domains.add("participants");
  }
  const bib = lastMatch(/\bbib(?:\s+number)?\s*#?\s*([136]\d{3}|k\d{3})\b/g);
  if (bib) {
    filters.bib = bib[1].toUpperCase();
    domains.add("participants");
  }
  const search = [
    ...String(query).matchAll(
      /\b(named|name\s+is|email\s+is|city\s+is)\s+["']?([^"'?\n]+)["']?/gi,
    ),
  ].at(-1);
  if (search) {
    filters.search = search[2]
      .replace(/\s+page\s+\d+\b.*$/i, "")
      .trim()
      .slice(0, 100);
    filters.searchField = /^city/i.test(search[1])
      ? "city"
      : /^email/i.test(search[1])
        ? "email"
        : "full_name";
    domains.add("participants");
  }
  const page = lastMatch(/\bpage\s+(\d+)\b/g);
  if (page)
    filters.offset =
      (Math.min(10000, Math.max(1, Number(page[1]))) - 1) * filters.limit;
  if (
    Object.keys(filters).some((key) => !["limit", "offset"].includes(key)) &&
    participantTopic
  )
    domains.add("participants");
  if (/\b(?:next page|page \d+)\b/.test(q)) domains.add("participants");
  // Simple scalar questions can bypass generation. Restrict this to exact supported forms.
  const directCount =
    /^how many (?:total )?(?:registered )?(riders|participants|registrations)(?: (?:are |have )?(?:registered|checked[ -]?in))?\??$/i.test(
      String(query).trim(),
    );
  return { domains: [...domains], filters, directCount };
}

async function buildAdminContext(repository, query = "") {
  const plan = planAdminQuery(query);
  const sources = {};
  const started = Date.now();
  const definitions = {
    analytics: [
      typeof repository?.getAiAnalytics === "function"
        ? "getAiAnalytics"
        : "getAnalytics",
      [],
      (r) => r,
    ],
    participants: [
      "getAiParticipantPage",
      [plan.filters],
      (r) => ({
        ...r,
        items: r.items.map((row) => pick(row, PARTICIPANT_FIELDS)),
      }),
    ],
    finance: [
      "getFinanceSummary",
      [],
      (r) =>
        pick(r, [
          "grossRevenue",
          "grossExpenses",
          "netProfit",
          "profitMargin",
          "breakEvenRiders",
          "paidCount",
          "regRevenue",
          "sponsorRevenue",
          "vendorRevenue",
          "delegationRevenue",
          "categoryExpenses",
        ]),
    ],
    volunteers: [
      "listVolunteerAccounts",
      [],
      (r) => ({
        items: r
          .slice(0, 30)
          .map((row) =>
            pick(row, ["volunteer_id", "display_name", "role", "active"]),
          ),
        total: r.length,
        truncated: r.length > 30,
      }),
    ],
    partners: [
      "listPartnerApplications",
      [{ limit: 21 }],
      (r) => ({
        items: r
          .slice(0, 20)
          .map((row) =>
            pick(row, [
              "id",
              "application_number",
              "company_name",
              "organization_name",
              "status",
            ]),
          ),
        truncated: r.length > 20,
        total: null,
      }),
    ],
    vendors: [
      "listVendorApplications",
      [{ limit: 21 }],
      (r) => ({
        items: r
          .slice(0, 20)
          .map((row) =>
            pick(row, [
              "id",
              "business_name",
              "stall_category",
              "stall_number",
              "status",
            ]),
          ),
        truncated: r.length > 20,
        total: null,
      }),
    ],
    delegations: [
      "listDelegations",
      [],
      (r) => ({
        items: r
          .slice(0, 30)
          .map((row) =>
            pick(row, [
              "id",
              "name",
              "designation",
              "organization",
              "status",
              "vip",
            ]),
          ),
        total: r.length,
        truncated: r.length > 30,
      }),
    ],
    members: [
      "listOrganizingMembers",
      [],
      (r) => ({
        items: r.slice(0, 30).map((row) => pick(row, ["name", "role"])),
        total: r.length,
        truncated: r.length > 30,
      }),
    ],
  };
  // Event settings provide the current dates/categories without copying static policy claims.
  const requested = ["settings", ...plan.domains];
  definitions.settings = [
    "getSiteSettings",
    [],
    (r) => ({
      ...pick(r, [
        "event_date",
        "event_location",
        "event_start_time",
        "race_categories",
        "prize_pool",
      ]),
      categoryPriceUnit: "paise",
    }),
  ];
  await Promise.all(
    requested.map(async (name) => {
      const [method, args, project] = definitions[name];
      const start = Date.now();
      try {
        if (typeof repository?.[method] !== "function")
          throw new Error("Unavailable operation");
        const result = await repository[method](...args);
        if (result == null) throw new Error("Missing result");
        sources[name] = {
          status: "available",
          retrievedAt: new Date().toISOString(),
          durationMs: Date.now() - start,
          data: project(result),
        };
      } catch {
        sources[name] = {
          status: "unavailable",
          durationMs: Date.now() - start,
        };
      }
    }),
  );
  return { plan, sources, durationMs: Date.now() - started };
}
module.exports = { planAdminQuery, buildAdminContext };
