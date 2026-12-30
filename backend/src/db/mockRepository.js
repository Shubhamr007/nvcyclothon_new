const { paymentNeedsReview } = require("../services/registrationPayment");
const {transactionContext,getTransaction} = require("../services/adminAudit");
const { assertRegistrationTransition } = require("../services/registrationTransitions");
const { parseVisitorRange, buildVisitorAnalytics } = require("../services/visitorAnalytics");
const { planBibAssignments } = require("../services/bibNumbers");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const {
  EARLY_BIRD_LIMIT,
  LAST_WEEK_START,
  RACE_CATEGORIES,
  SITE_SECTIONS,
  DEFAULT_SOCIAL_LINKS,
} = require("../constants");
const {
  ConflictError,
  NotFoundError,
  ValidationError,
} = require("../errors");
const { DEFAULT_EVENT_BUDGET, calculateFinancialTotals } = require("../services/defaultBudget");
const { activeSeatCounts, buildRegistrationAvailability, effectiveEventCapacity, currentRegistrationPrice, mergeRaceCategories } = require("../services/registrationOperations");

function defaultSiteSettings() {
  const sections = {};
  for (const key of SITE_SECTIONS) {
    sections[key] = true;
  }
  return {
    event_date: "2026-11-22",
    event_start_time: "5:30 AM",
    event_location: "Rewa, Madhya Pradesh",
    edition_label: "3rd Edition",
    registration_open: true,
    registration_tentative_date: "Upcoming Monday at 10:00 AM",
    partner_applications_open: true,
    vendor_applications_open: true,
    early_bird_limit: EARLY_BIRD_LIMIT,
    early_bird_enabled: true,
    event_capacity: 500,
    race_categories: {
      "60 Km Road Challenge": {
        capacity: 100,
        min_age: 18,
        max_age: null,
        early_bird: 89_900,
        regular: 109_900,
        last_week: 129_900,
      },
      "30 Km MTB Challenge": {
        capacity: 150,
        min_age: 16,
        max_age: null,
        early_bird: 79_900,
        regular: 99_900,
        last_week: 119_900,
      },
      "10 Km Green Ride": {
        capacity: 200,
        min_age: 10,
        max_age: null,
        early_bird: 39_900,
        regular: 49_900,
        last_week: 59_900,
      },
      "Kid-o-thon": {
        capacity: 50,
        min_age: 10,
        max_age: 13,
        early_bird: 29_900,
        regular: 29_900,
        last_week: 29_900,
      },
    },
    hero_images: [],
    feature_section: {
      enabled: false,
      eyebrow: "",
      title: "",
      body: "",
      image_url: "",
    },
    prize_pool: {
      enabled: true,
      eyebrow: "60 Km Road Challenge",
      title: "Cash prizes",
      body: "One podium allocation for the top three finishers.",
      total: "₹37,000",
      prizes: [
        { label: "1st place", amount: "₹21,000", detail: "60 Km Road Challenge" },
        { label: "2nd place", amount: "₹10,000", detail: "60 Km Road Challenge" },
        { label: "3rd place", amount: "₹6,000", detail: "60 Km Road Challenge" },
      ],
      terms: "",
    },
    participant_kit: {
      enabled: true,
      eyebrow: "Included with your category",
      title: "Your ride-day kit.",
      body: "Each ride has its own kit. Check the inclusions for your selected category.",
      items: ["Category-specific rider kit", "See your selected category for inclusions"],
      note: "Jerseys are included with the 60 km Road and 30 km MTB challenges.",
    },
    sections,
    social_links: { ...DEFAULT_SOCIAL_LINKS },
    event_budget: { ...DEFAULT_EVENT_BUDGET },
    updated_at: null,
  };
}

function mergeSiteSettings(current, patch) {
  const next = { ...current };
  const allowedKeys = [
    "event_date",
    "event_start_time",
    "event_location",
    "edition_label",
    "registration_open",
    "registration_tentative_date",
    "partner_applications_open",
    "vendor_applications_open",
    "hero_images",
    "early_bird_limit",
    "early_bird_enabled",
  ];
  for (const key of allowedKeys) {
    if (patch[key] !== undefined) {
      next[key] = patch[key];
    }
  }
  if (patch.race_categories && typeof patch.race_categories === "object") {
    const base = current.race_categories || defaultSiteSettings().race_categories;
    const merged = { ...base };
    for (const [key, value] of Object.entries(patch.race_categories)) {
      if (!Object.hasOwn(RACE_CATEGORIES, key)) throw new ValidationError("Select a valid race category");
      if (value && typeof value === "object") {
        merged[key] = {
          ...(merged[key] || {}),
          ...value,
        };
      }
    }
    for (const category of Object.values(merged)) {
      if (category.min_age != null && category.max_age != null && category.min_age > category.max_age) {
        throw new ValidationError("Minimum age cannot exceed maximum age");
      }
    }
    next.race_categories = merged;
  }
  if (patch.feature_section && typeof patch.feature_section === "object") {
    next.feature_section = { ...current.feature_section, ...patch.feature_section };
  }
  for (const key of ["prize_pool", "participant_kit", "event_budget"]) {
    if (patch[key] && typeof patch[key] === "object") {
      next[key] = { ...(current[key] || defaultSiteSettings()[key]), ...patch[key] };
    }
  }
  if (patch.sections && typeof patch.sections === "object") {
    const nextSections = { ...defaultSiteSettings().sections, ...(current.sections || {}) };
    for (const key of SITE_SECTIONS) {
      if (patch.sections[key] !== undefined) {
        nextSections[key] = Boolean(patch.sections[key]);
      }
    }
    next.sections = nextSections;
  }
  if (patch.social_links && typeof patch.social_links === "object") {
    next.social_links = {
      ...(current.social_links || defaultSiteSettings().social_links),
      ...patch.social_links,
    };
  }
  next.updated_at = new Date().toISOString();
  return next;
}

class MockRepository {
  constructor() {
    this.reset();
  }

  reset() {
    this.tables = {
      products: [],
      wholesale_uploads: [],
      customers: [],
      orders: [],
      order_items: [],
      cyclothon_registrations: [],
      bib_number_counters: {},
      admin_browser_sessions: {},
      volunteer_checkin_logs: [],
      event_offers: [],
      chief_guests: [],
      organizing_members: [],
      sponsorship_tiers: [],
      delegations: [],
      community_posts: [],
      volunteer_accounts: [],
      rider_passes: [],
      participation_certificates: [],
      registration_email_deliveries: [],
      registration_followup_tokens: [],
      registration_email_verifications: [],
      admin_users: [],
      page_visits: [],
      partner_applications: [],
      partner_brand_assets: [],
      partner_deliverables: [],
      partner_payments: [],
      vendor_applications: [],
      gallery_items: [],
      ai_feedbacks: [],
      ai_conversations: [],
      ai_messages: [],
    };
    this.ids = {
      products: 1,
      wholesale_uploads: 1,
      customers: 1,
      orders: 1,
      order_items: 1,
      cyclothon_registrations: 1,
      volunteer_checkin_logs: 1,
      event_offers: 1,
      chief_guests: 1,
      organizing_members: 1,
      sponsorship_tiers: 1,
      delegations: 1,
      community_posts: 1,
      volunteer_accounts: 1,
      rider_passes: 1,
      participation_certificates: 1,
      registration_email_deliveries: 1,
      registration_followup_tokens: 1,
      admin_users: 1,
      page_visits: 1,
      partner_applications: 1,
      partner_brand_assets: 1,
      partner_deliverables: 1,
      partner_payments: 1,
      vendor_applications: 1,
      gallery_items: 1,
    };
    this.siteSettings = defaultSiteSettings();
  }

  async init() {}

  async withTransaction(work) {
    if (getTransaction(this)) return work();
    const previous = this.transactionLock || Promise.resolve();
    let unlock;
    this.transactionLock = new Promise(resolve => { unlock=resolve; });
    await previous;
    const snapshot=structuredClone({tables:this.tables,ids:this.ids,siteSettings:this.siteSettings});
    try { return await transactionContext.run({repository:this,client:{}},()=>work()); }
    catch(error) { Object.assign(this,snapshot); throw error; }
    finally { unlock(); }
  }

  async close() {}

  now() {
    return new Date();
  }

  nextId(table) {
    const id = this.ids[table];
    this.ids[table] += 1;
    return id;
  }

  clone(record) {
    return JSON.parse(JSON.stringify(record));
  }

  async seedProducts(catalogue) {
    const existing = new Set(this.tables.products.map((item) => item.slug));
    for (const product of catalogue) {
      if (existing.has(product.slug)) {
        continue;
      }
      this.tables.products.push({
        id: this.nextId("products"),
        slug: product.slug,
        name: product.name,
        origin: product.origin,
        price_paise: product.price_paise,
        description: product.description ?? null,
        image_url: product.image_url ?? null,
        inventory: product.inventory ?? 0,
        created_at: this.now(),
      });
    }
  }

  async ensureAdminUser(username, bootstrapPassword) {
    if (this.tables.admin_users.some((item) => item.username === username)) {
      return;
    }
    if (!bootstrapPassword) {
      throw new Error("ADMIN_BOOTSTRAP_PASSWORD is required to initialize the admin user");
    }
    this.tables.admin_users.push({
      id: this.nextId("admin_users"),
      username,
      password_hash: await bcrypt.hash(bootstrapPassword, 4),
      active: true, role:"owner",
    });
  }

  async auditSnapshot(method,args) {
    return require('../services/adminAuditSnapshot').auditSnapshot(this,method,args);
  }

  async getAdminUser(username) {
    return this.tables.admin_users.find((item) => item.username === username) || null;
  }

  async listProducts() {
    return this.tables.products
      .slice()
      .sort((a, b) => a.id - b.id)
      .map((item) => this.clone(item));
  }

  async getProductBySlug(slug) {
    const product = this.tables.products.find((item) => item.slug === slug);
    return product ? this.clone(product) : null;
  }

  async createProduct(payload) {
    if (this.tables.products.some((item) => item.slug === payload.slug)) {
      throw new ConflictError("A product with this slug already exists");
    }
    const product = {
      id: this.nextId("products"),
      created_at: this.now(),
      description: null,
      image_url: null,
      ...payload,
    };
    this.tables.products.push(product);
    return this.clone(product);
  }

  async updateProductBySlug(slug, payload) {
    const product = this.tables.products.find((item) => item.slug === slug);
    if (!product) {
      return null;
    }
    Object.assign(product, payload);
    return this.clone(product);
  }

  async deleteProductBySlug(slug) {
    const index = this.tables.products.findIndex((item) => item.slug === slug);
    if (index < 0) {
      return false;
    }
    this.tables.products.splice(index, 1);
    return true;
  }

  async createOrder(payload) {
    const productMap = new Map();
    for (const line of payload.items) {
      const product = this.tables.products.find((item) => item.id === line.product_id);
      if (!product) {
        throw new NotFoundError("One or more products no longer exist");
      }
      productMap.set(product.id, product);
    }

    for (const line of payload.items) {
      const product = productMap.get(line.product_id);
      if (product.inventory < line.quantity) {
        throw new ConflictError(`Insufficient stock for ${product.name}`);
      }
    }

    let customer = this.tables.customers.find(
      (item) => item.email.toLowerCase() === payload.email.toLowerCase()
    );
    if (!customer) {
      customer = {
        id: this.nextId("customers"),
        email: payload.email.toLowerCase(),
        name: payload.customer_name,
        phone: payload.phone ?? null,
        created_at: this.now(),
      };
      this.tables.customers.push(customer);
    } else {
      customer.name = payload.customer_name;
      customer.phone = payload.phone ?? null;
    }

    const total_paise = payload.items.reduce((sum, line) => {
      const product = productMap.get(line.product_id);
      return sum + product.price_paise * line.quantity;
    }, 0);

    const order = {
      id: this.nextId("orders"),
      customer_id: customer.id,
      status: "pending",
      payment_status: "pending",
      total_paise,
      shipping_address: payload.shipping_address,
      created_at: this.now(),
    };
    this.tables.orders.push(order);

    const items = [];
    for (const line of payload.items) {
      const product = productMap.get(line.product_id);
      product.inventory -= line.quantity;
      const orderItem = {
        id: this.nextId("order_items"),
        order_id: order.id,
        product_id: product.id,
        quantity: line.quantity,
        unit_price_paise: product.price_paise,
      };
      this.tables.order_items.push(orderItem);
      items.push(orderItem);
    }

    return this.clone({
      ...order,
      items,
    });
  }

  async listOrders() {
    return this.tables.orders
      .slice()
      .sort((a, b) => b.id - a.id)
      .map((order) => ({
        ...this.clone(order),
        items: this.tables.order_items
          .filter((item) => item.order_id === order.id)
          .map((item) => this.clone(item)),
      }));
  }

  calculateRegistrationFee(rideCategory, eventDate = "2026-11-22", customCategories = null, customEarlyBirdLimit = null, customEarlyBirdEnabled = null, eventCapacity = null) {
    const categories = customCategories || this.siteSettings?.race_categories || RACE_CATEGORIES;
    const category = categories[rideCategory] || RACE_CATEGORIES[rideCategory];
    if (!category) throw new ValidationError("Select a valid race category");
    const counts = activeSeatCounts(this.tables.cyclothon_registrations, new Date(this.now()));
    const categoryCount = counts.byCategory[rideCategory]?.occupied || 0;
    if (counts.occupied >= (eventCapacity || effectiveEventCapacity({ ...this.siteSettings, race_categories: categories }))) {
      throw new ConflictError("Event capacity is full", "EVENT_CAPACITY_REACHED");
    }
    if (categoryCount >= category.capacity) {
      throw new ConflictError(`${rideCategory} is full`);
    }
    const isEarlyBirdActive = typeof customEarlyBirdEnabled === "boolean"
      ? customEarlyBirdEnabled
      : (this.siteSettings?.early_bird_enabled !== false);
    const earlyBirdThreshold = typeof customEarlyBirdLimit === "number"
      ? customEarlyBirdLimit
      : (typeof this.siteSettings?.early_bird_limit === "number" ? this.siteSettings.early_bird_limit : EARLY_BIRD_LIMIT);
    return currentRegistrationPrice({
      now: new Date(this.now()), eventDate, categoryName: rideCategory, category,
      earlyBirdEnabled: isEarlyBirdActive, earlyBirdLimit: earlyBirdThreshold,
      occupiedCount: counts.paid,
    })?.amount_paise;
  }

  generateCheckinToken() {
    return crypto.randomBytes(18).toString("base64url");
  }

  async createCyclothonRegistration(payload, options = {}) {
    return this.withTransaction(async () => {
    const settings = await this.getSiteSettings();
    if (!settings.registration_open) throw new ValidationError("Registration is currently closed");
    require("../services/validation").validateCategoryAge(payload, settings.race_categories);
    options = { ...options, eventDate: settings.event_date, raceCategories: settings.race_categories,
      earlyBirdLimit: settings.early_bird_limit, earlyBirdEnabled: settings.early_bird_enabled !== false,
      eventCapacity: settings.event_capacity };

    const duplicate = this.tables.cyclothon_registrations.find(
      (item) => item.email.toLowerCase() === payload.email.toLowerCase()
    );
    if (duplicate) {
      throw new ConflictError("This email is already registered for NV Cyclothon");
    }

    if (options.emailVerificationRequired) await require("../services/registrationEmailVerification").consumeVerification(this, payload.email_verification_token, payload.email);
    const registrationFee = this.calculateRegistrationFee(
      payload.ride_category,
      options.eventDate,
      options.raceCategories,
      options.earlyBirdLimit,
      options.earlyBirdEnabled,
      options.eventCapacity
    );

    if (payload.expected_fee_paise !== undefined && payload.expected_fee_paise !== null) {
      if (Number(payload.expected_fee_paise) !== registrationFee) {
        throw new ConflictError(
          "Pricing configuration has changed since you loaded the form. Please review the updated fee before completing registration.",
          "PRICE_CHANGED"
        );
      }
    }

    const isPaidRegistration = options.paymentEnabled;
    const registration = {
      id: this.nextId("cyclothon_registrations"),
      full_name: payload.full_name,
      email: payload.email.toLowerCase(),
      email_verified_at: options.emailVerificationRequired ? this.now().toISOString() : null,
      phone: payload.phone,
      age: payload.age,
      city: payload.city,
      address_line1: payload.address_line1 || null,
      address_line2: payload.address_line2 || null,
      state: payload.state || null,
      postal_code: payload.postal_code || null,
      gender: payload.gender,
      ride_category: payload.ride_category,
      organization_type: payload.organization_type || "Individual",
      organization_name: payload.organization_name || null,
      emergency_contact: payload.emergency_contact,
      t_shirt_size: payload.t_shirt_size,
      waiver_accepted: true,
      privacy_accepted: true,
      waiver_accepted_at: this.now().toISOString(),
      privacy_accepted_at: this.now().toISOString(),
      privacy_notice_version: "nvc-2026-2",
      registration_details_completed_at: null,
      guardian_name: payload.guardian_name || null,
      guardian_relationship: payload.guardian_relationship || null,
      guardian_email: payload.guardian_email || null,
      guardian_phone: payload.guardian_phone || null,
      guardian_consent_accepted: Boolean(payload.guardian_consent_accepted),
      guardian_consent_at: payload.guardian_consent_at || null,
      guardian_consent_source: payload.guardian_consent_accepted ? "online-declaration" : (Number(payload.age) < 18 && payload.guardian_name ? "participant-provided" : "not-applicable"),
      media_consent_accepted: Boolean(payload.media_consent_accepted),
      media_consent_at: payload.media_consent_at || null,
      status: isPaidRegistration ? "pending" : "approved",
      registration_fee_paise: registrationFee,
      payment_status: isPaidRegistration ? "pending" : "paid",
      payment_order_id: null,
      payment_id: null,
      payment_bank_reference: null,
      payment_method: null,
      cashfree_payment_time: null,
      payment_signature: null,
      payment_provider: "cashfree",
      payment_verified_at: isPaidRegistration ? null : this.now(),
      bib_number: null,
      checkin_token: null,
      checked_in_at: null,
      checked_in_by: null,
      checkin_method: null,
      checkin_device: null,
      batch_name: null,
      whatsapp_use_primary: payload.whatsapp_use_primary !== false,
      whatsapp_number: payload.whatsapp_number || null,
      preferred_whatsapp_number:
        payload.preferred_whatsapp_number !== undefined
          ? payload.preferred_whatsapp_number
          : (payload.whatsapp_use_primary !== false ? payload.phone : (payload.whatsapp_number || null)),
      whatsapp_opt_in: Boolean(payload.whatsapp_opt_in),
      whatsapp_consent_at:
        payload.whatsapp_consent_at !== undefined
          ? payload.whatsapp_consent_at
          : (payload.whatsapp_opt_in ? this.now().toISOString() : null),
      created_at: this.now(),
    };

    let checkout = null;
    if (options.paymentEnabled) {
      const order = await options.createPaymentOrder({
        amountPaise: registration.registration_fee_paise,
        receipt: `cyclothon-${crypto.randomUUID()}`,
        registration,
      });
      registration.payment_order_id = order.id;
      registration.payment_provider = "cashfree";
      checkout = {
        provider: "cashfree",
        order_id: order.id,
        payment_session_id: order.payment_session_id,
        mode: order.mode,
      };
    }

    this.tables.cyclothon_registrations.push(registration);
    return {
      registration: this.clone(registration),
      checkout,
    };
    });
  }

  async getRegistrationByOrderId(orderId) {
    const registration = this.tables.cyclothon_registrations.find(
      (item) => item.payment_order_id === orderId
    );
    return registration ? this.clone(registration) : null;
  }

  async verifyCyclothonPayment(registrationId, payload, expectedSignature) {
    return this.withTransaction(async () => {
    const registration = this.tables.cyclothon_registrations.find(
      (item) => item.id === registrationId
    );
    const existingOrderId = registration?.payment_order_id;
    if (!registration || !existingOrderId) {
      throw new NotFoundError("Payment registration not found");
    }

    const orderId = payload.order_id || payload.payment_order_id;
    const paymentId = payload.payment_id;
    const signature = payload.signature || payload.payment_signature;

    if (orderId !== existingOrderId) {
      throw new ValidationError("Payment order does not match this registration");
    }

    if (expectedSignature && signature !== expectedSignature) {
      throw new ValidationError("Payment signature verification failed");
    }

    if (registration.payment_status === "paid") {
      const existingPaymentId = registration.payment_id;
      if (existingPaymentId === paymentId) {
        return { ...this.clone(registration), payment_just_verified: false };
      }
      throw new ConflictError("This registration has already been paid");
    }


    const duplicatePayment = this.tables.cyclothon_registrations.find(
      (item) =>
        item.id !== registration.id &&
        item.payment_id && item.payment_id === paymentId
    );
    if (duplicatePayment) {
      throw new ConflictError("This payment has already been recorded");
    }

    const settings = await this.getSiteSettings();
    if (paymentNeedsReview(registration, settings, this.tables.cyclothon_registrations.filter(item => item.id !== registrationId), this.now())) registration.status = "cancelled";
    registration.payment_status = "paid";
    if (registration.status === "pending") {
      registration.status = "approved";
    }
    registration.payment_id = paymentId;
    registration.payment_bank_reference = payload.bank_reference || null;
    registration.payment_method = payload.payment_method || null;
    registration.cashfree_payment_time = payload.payment_time || null;
    registration.payment_signature = signature;
    registration.payment_provider = "cashfree";
    registration.payment_verified_at = this.now();

    return { ...this.clone(registration), payment_just_verified: true };
    });
  }

  async markCyclothonPaymentFromWebhook({ orderId, paymentId, bankReference, paymentTime, paymentMethod }) {
    const registration = await this.getRegistrationByOrderId(orderId);
    if (!registration) throw new NotFoundError("Payment registration not found");
    return this.verifyCyclothonPayment(registration.id, { order_id: orderId, payment_id: paymentId,
      signature: "cashfree-signed-webhook", bank_reference: bankReference,
      payment_time: paymentTime, payment_method: paymentMethod }, "cashfree-signed-webhook");
  }

  async createAdminBrowserSession(tokenHash, expiresAt, username = "admin") {
    this.tables.admin_browser_sessions[tokenHash] = { expires_at: expiresAt.toISOString(), username };
  }

  async getAdminBrowserSession(tokenHash) {
    const session = this.tables.admin_browser_sessions[tokenHash];
    if (!session || Date.parse(session.expires_at) <= Date.now()) return null;
    const user = await this.getAdminUser(session.username || 'admin');
    return user ? {...session, user_id:user.id, username:user.username, role:user.role || 'owner', active:user.active} : null;
  }

  async deleteAdminBrowserSession(tokenHash) {
    delete this.tables.admin_browser_sessions[tokenHash];
  }

  async assignBibNumbers(ids) {
    const rows = this.tables.cyclothon_registrations.filter((r) => ids.includes(r.id));
    const plan = planBibAssignments(rows, ids, this.tables.bib_number_counters, this.tables.cyclothon_registrations);
    for (const item of plan.updates) rows.find((r) => r.id === item.id).bib_number = item.bib_number;
    this.tables.bib_number_counters = plan.counters;
    const { updates, counters, ...result } = plan;
    return result;
  }

  async getAiAnalytics() {
    const rows = this.tables.cyclothon_registrations;
    const paid = rows.filter((row) => row.payment_status === 'paid');
    const routes = {};
    for (const row of rows) routes[row.ride_category] = (routes[row.ride_category] || 0) + 1;
    return {
      total_registrations: rows.length,
      approved_registrations: rows.filter((row) => row.status === 'approved').length,
      checked_in_registrations: rows.filter((row) => row.status === 'checked_in' || row.checked_in_at).length,
      paid_registrations: paid.length,
      total_revenue_paise: paid.reduce((sum, row) => sum + Number(row.registration_fee_paise || 0), 0),
      registrations_by_route: routes,
    };
  }

  async getAiParticipantPage(filters = {}) {
    let items = this.tables.cyclothon_registrations.filter((row) => {
      if (filters.id && row.id !== filters.id) return false;
      if (filters.bib && row.bib_number !== filters.bib) return false;
      if (filters.route && row.ride_category !== filters.route) return false;
      if (filters.status && row.status !== filters.status) return false;
      if (filters.payment === 'paid' && row.payment_status !== 'paid') return false;
      if (filters.payment === 'unpaid' && row.payment_status === 'paid') return false;
      const checked = row.status === 'checked_in' || Boolean(row.checked_in_at);
      if (typeof filters.checkedIn === 'boolean' && checked !== filters.checkedIn) return false;
      const searchValues = ['full_name', 'email', 'city'].includes(filters.searchField) ? [row[filters.searchField]] : [row.full_name, row.email, row.city];
      if (filters.search && !searchValues.some((v) => String(v || '').toLowerCase().includes(filters.search.toLowerCase()))) return false;
      return true;
    });
    items.sort((a, b) => new Date(b.created_at) - new Date(a.created_at) || b.id - a.id);
    const total = items.length;
    const limit = Math.min(50, Math.max(1, Number(filters.limit) || 20));
    const offset = Math.min(200000, Math.max(0, Number(filters.offset) || 0));
    items = this.clone(items.slice(offset, offset + limit));
    return { items, total, limit, offset, truncated: offset + items.length < total, filters };
  }

  async listRegistrations(filters = {}) {
    const { search, status, route, limit, offset } = filters || {};
    let items = this.tables.cyclothon_registrations.slice();

    if (status && status !== "all") {
      items = items.filter((item) => item.status === status);
    }
    if (route && route !== "all") {
      items = items.filter((item) => item.ride_category === route);
    }
    if (search && String(search).trim()) {
      const q = String(search).trim().toLowerCase();
      const idCandidate = Number.parseInt(q, 10);
      const digits = q.replace(/\D+/g, "");
      items = items.filter((item) => {
        if (Number.isInteger(idCandidate) && item.id === idCandidate) return true;
        const phoneDigits = String(item.phone || "").replace(/\D+/g, "");
        return (
          String(item.bib_number || "").toLowerCase().includes(q) ||
          String(item.full_name || "").toLowerCase().includes(q) ||
          String(item.email || "").toLowerCase().includes(q) ||
          String(item.city || "").toLowerCase().includes(q) ||
          (digits && phoneDigits.includes(digits))
        );
      });
    }

    items.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    if (offset && Number.isInteger(Number(offset)) && Number(offset) > 0) {
      items = items.slice(Number(offset));
    }
    if (limit && Number.isInteger(Number(limit)) && Number(limit) > 0) {
      items = items.slice(0, Number(limit));
    }

    return items.map((item) => ({
      ...this.clone(item),
      rider_pass_status: this.tables.rider_passes.find((pass) => pass.registration_id === item.id)?.status || null,
      certificate_status: this.tables.participation_certificates.find((certificate) => certificate.registration_id === item.id)?.status || null,
      certificate_recipient: this.tables.registration_email_deliveries.find((delivery) => delivery.registration_id === item.id && delivery.email_type === "certificate")?.recipient || null,
      certificate_delivery_status: this.tables.registration_email_deliveries.find((delivery) => delivery.registration_id === item.id && delivery.email_type === "certificate")?.status || null,
      certificate_sent_at: this.tables.registration_email_deliveries.find((delivery) => delivery.registration_id === item.id && delivery.email_type === "certificate")?.sent_at || null,
      certificate_attempt_count: this.tables.registration_email_deliveries.find((delivery) => delivery.registration_id === item.id && delivery.email_type === "certificate")?.attempt_count || null,
      registration_email_status: this.tables.registration_email_deliveries.find((delivery) => delivery.registration_id === item.id && delivery.email_type === "registration_confirmation")?.status || null,
      followup_email_status: this.tables.registration_email_deliveries.find((delivery) => delivery.registration_id === item.id && delivery.email_type === "registration_followup")?.status || null,
    }));
  }

  async getRegistrationById(registrationId) {
    const registration = this.tables.cyclothon_registrations.find(
      (item) => item.id === registrationId
    );
    return registration ? this.clone(registration) : null;
  }

  async getOrCreateCheckinToken(registrationId) {
    const registration = this.tables.cyclothon_registrations.find(
      (item) => item.id === Number(registrationId)
    );
    if (!registration) return null;
    if (!registration.checkin_token) {
      registration.checkin_token = this.generateCheckinToken();
    }
    return registration.checkin_token;
  }

  async upsertRegistrationFollowupToken(registrationId, tokenHash, expiresAt) {
    const registration = this.tables.cyclothon_registrations.find((item) => item.id === Number(registrationId));
    if (!registration) return false;
    const entry = { registration_id: registration.id, token_hash: tokenHash, expires_at: expiresAt, completed_at: null, created_at: this.now().toISOString() };
    const index = this.tables.registration_followup_tokens.findIndex((item) => item.registration_id === registration.id);
    if (index >= 0) this.tables.registration_followup_tokens[index] = entry;
    else this.tables.registration_followup_tokens.push(entry);
    return true;
  }

  async getRegistrationFollowupByTokenHash(tokenHash) {
    const token = this.tables.registration_followup_tokens.find((item) => item.token_hash === tokenHash && !item.completed_at && new Date(item.expires_at) > this.now());
    if (!token) return null;
    const registration = this.tables.cyclothon_registrations.find((item) => item.id === token.registration_id);
    if (!registration) return null;
    return this.clone(require("../services/registrationReview").registrationReview(registration));
  }

  async submitRegistrationFollowup(tokenHash, payload) {
    return this.withTransaction(async () => {
      const token=this.tables.registration_followup_tokens.find(item=>item.token_hash===tokenHash&&!item.completed_at&&new Date(item.expires_at)>this.now());
      if(!token) return null;
      const registration=this.tables.cyclothon_registrations.find(item=>item.id===token.registration_id);
      if(!registration) return null;
      const patch=require("../services/registrationReview").reviewPatch(registration,payload);
      Object.assign(registration,patch,{registration_details_completed_at:this.now().toISOString()});
      token.completed_at=this.now().toISOString();
      return {id:registration.id};
    });
  }

  async recordEmailDelivery({ registrationId, emailType, recipient, subject, sent, status = sent ? "sent" : "failed", errorMessage = null }) {
    const existing = this.tables.registration_email_deliveries.find(
      (item) => item.registration_id === registrationId && item.email_type === emailType
    );
    if (existing) {
      existing.recipient = recipient;
      existing.subject = subject;
      existing.status = status;
      existing.attempt_count += 1;
      existing.last_error = errorMessage;
      existing.sent_at = sent ? this.now() : existing.sent_at;
      existing.updated_at = this.now();
      return;
    }
    this.tables.registration_email_deliveries.push({
      id: this.nextId("registration_email_deliveries"), registration_id: registrationId, email_type: emailType,
      recipient, subject, status, attempt_count: 1, last_error: errorMessage,
      sent_at: sent ? this.now() : null, created_at: this.now(), updated_at: this.now(),
    });
  }

  async recordRiderPass(registrationId, sent) {
    const existing = this.tables.rider_passes.find((item) => item.registration_id === registrationId);
    if (existing) {
      existing.status = sent || existing.status === "sent" ? "sent" : "generated";
      existing.generated_at = this.now();
      existing.emailed_at = sent ? this.now() : existing.emailed_at;
      return;
    }
    this.tables.rider_passes.push({ id: this.nextId("rider_passes"), registration_id: registrationId, template_version: "2026-approved", status: sent ? "sent" : "generated", generated_at: this.now(), emailed_at: sent ? this.now() : null });
  }

  async recordParticipationCertificate(registrationId, sent) {
    const existing = this.tables.participation_certificates.find((item) => item.registration_id === registrationId);
    if (existing) {
      existing.status = sent ? "sent" : "generated";
      existing.generated_at = this.now();
      existing.emailed_at = sent ? this.now() : existing.emailed_at;
      return;
    }
    this.tables.participation_certificates.push({ id: this.nextId("participation_certificates"), registration_id: registrationId, template_version: "2026-approved", status: sent ? "sent" : "generated", generated_at: this.now(), emailed_at: sent ? this.now() : null });
  }

  async updateRegistrationStatus(registrationId, status) {
    const registration = this.tables.cyclothon_registrations.find(
      (item) => item.id === registrationId
    );
    if (!registration) {
      return null;
    }
    assertRegistrationTransition(registration,status);
    registration.status = status;
    return this.clone(registration);
  }

  async updateGuardianConsent(registrationId, payload) {
    const registration = this.tables.cyclothon_registrations.find(
      (item) => item.id === Number(registrationId) && Number(item.age) < 18
    );
    if (!registration) return null;
    Object.assign(registration, payload, {
      guardian_consent_accepted: true,
      guardian_consent_source: "in-person-admin",
    });
    return this.clone(registration);
  }

  async bulkUpdateRegistrationStatus(registrationIds, status) {
    const ids = [...new Set(registrationIds)].sort((a, b) => a - b);
    this.tables.cyclothon_registrations.filter(row => ids.includes(row.id)).forEach(row => assertRegistrationTransition(row,status));
    let updated = 0;
    const found = new Set();
    for (const registration of this.tables.cyclothon_registrations) {
      if (ids.includes(registration.id)) {
        registration.status = status;
        found.add(registration.id);
        updated += 1;
      }
    }

    return {
      updated,
      missing_ids: ids.filter((id) => !found.has(id)),
    };
  }

  async bulkAssignCyclothonBatch(registrationIds, batchName) {
    const ids = [...new Set(registrationIds)].sort((a, b) => a - b);
    let updated = 0;
    const found = new Set();
    const normalizedBatch = batchName && String(batchName).trim() ? String(batchName).trim() : null;
    for (const registration of this.tables.cyclothon_registrations) {
      if (ids.includes(registration.id)) {
        registration.batch_name = normalizedBatch;
        found.add(registration.id);
        updated += 1;
      }
    }

    return {
      updated,
      batch_name: normalizedBatch,
      missing_ids: ids.filter((id) => !found.has(id)),
    };
  }

  async searchRegistrationsForCheckin(query, limit = 25) {
    const trimmed = String(query || "").trim().toLowerCase();
    if (!trimmed) {
      return [];
    }
    const exactBib = this.tables.cyclothon_registrations.find((r) => r.bib_number && r.bib_number.toLowerCase() === trimmed);
    if (exactBib) return [this.clone(exactBib)];
    const idCandidate = Number.parseInt(trimmed.replace(/^#/, ''), 10);
    const digits = trimmed.replace(/\D+/g, "");

    const results = this.tables.cyclothon_registrations
      .filter((registration) => {
        if (Number.isInteger(idCandidate) && registration.id === idCandidate) {
          return true;
        }
        const phoneDigits = String(registration.phone || "").replace(/\D+/g, "");
        return (
          String(registration.full_name || "").toLowerCase().includes(trimmed) ||
          String(registration.email || "").toLowerCase().includes(trimmed) ||
          String(registration.city || "").toLowerCase().includes(trimmed) ||
          (digits && phoneDigits.includes(digits))
        );
      })
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, limit)
      .map((item) => ({
        id: item.id,
        bib_number: item.bib_number,
        full_name: item.full_name,
        email: item.email,
        phone: item.phone,
        city: item.city,
        ride_category: item.ride_category,
        status: item.status,
        payment_status: item.payment_status,
        checked_in_at: item.checked_in_at,
        checked_in_by: item.checked_in_by,
        checkin_method: item.checkin_method,
        payment_verified_at: item.payment_verified_at,
        created_at: item.created_at,
      }));

    return results;
  }

  addCheckinLog(payload) {
    this.tables.volunteer_checkin_logs.push({
      id: this.nextId("volunteer_checkin_logs"),
      registration_id: payload.registrationId,
      volunteer_name: payload.volunteerName,
      method: payload.method,
      source_device: payload.sourceDevice,
      outcome: payload.outcome,
      notes: payload.notes,
      scanned_at: this.now(),
    });
  }

  finalizeCheckin(registration, metadata) {
    if (registration.payment_status !== "paid") {
      this.addCheckinLog({
        registrationId: registration.id,
        volunteerName: metadata.volunteerName,
        method: metadata.method,
        sourceDevice: metadata.sourceDevice,
        outcome: "payment_pending",
        notes: "Payment verification is pending",
      });
      throw new ConflictError("Payment is not verified for this participant");
    }

    if (registration.status === "cancelled") {
      this.addCheckinLog({
        registrationId: registration.id,
        volunteerName: metadata.volunteerName,
        method: metadata.method,
        sourceDevice: metadata.sourceDevice,
        outcome: "cancelled",
        notes: "Registration is cancelled",
      });
      throw new ConflictError("Cancelled registrations cannot be checked in");
    }

    if (registration.status === "checked_in") {
      this.addCheckinLog({
        registrationId: registration.id,
        volunteerName: metadata.volunteerName,
        method: metadata.method,
        sourceDevice: metadata.sourceDevice,
        outcome: "duplicate",
        notes: "Participant already checked in",
      });
      return {
        already_checked_in: true,
        registration: this.clone(registration),
      };
    }

    registration.status = "checked_in";
    registration.checked_in_at = registration.checked_in_at || this.now();
    registration.checked_in_by = metadata.volunteerName;
    registration.checkin_method = metadata.method;
    registration.checkin_device = metadata.sourceDevice;

    this.addCheckinLog({
      registrationId: registration.id,
      volunteerName: metadata.volunteerName,
      method: metadata.method,
      sourceDevice: metadata.sourceDevice,
      outcome: "checked_in",
      notes: null,
    });

    return {
      already_checked_in: false,
      registration: this.clone(registration),
    };
  }

  async checkInByToken(checkinToken, metadata) {
    const registration = this.tables.cyclothon_registrations.find(
      (item) => item.checkin_token === checkinToken
    );
    if (!registration) {
      throw new NotFoundError("Participant not found for this QR code");
    }
    return this.finalizeCheckin(registration, metadata);
  }

  async checkInByRegistrationId(registrationId, metadata) {
    const registration = this.tables.cyclothon_registrations.find(
      (item) => item.id === registrationId
    );
    if (!registration) {
      throw new NotFoundError("Participant not found");
    }
    return this.finalizeCheckin(registration, metadata);
  }

  async getRegistrationsByIds(ids) {
    const set = new Set(ids);
    return this.tables.cyclothon_registrations
      .filter((item) => set.has(item.id))
      .map((item) => this.clone(item));
  }

  async listRegistrationContacts() {
    return this.tables.cyclothon_registrations.map((item) => ({
      id: item.id,
      email: item.email,
    }));
  }

  async listRegistrationEmails() {
    return this.tables.cyclothon_registrations.map((item) => item.email);
  }

  async getAnalytics() {
    const statuses = {};
    const routes = {};
    for (const registration of this.tables.cyclothon_registrations) {
      statuses[registration.status] = (statuses[registration.status] || 0) + 1;
      routes[registration.ride_category] = (routes[registration.ride_category] || 0) + 1;
    }

    const cityMap = {};
    for (const registration of this.tables.cyclothon_registrations) {
      cityMap[registration.city] = (cityMap[registration.city] || 0) + 1;
    }

    const now=this.now();
    const {day,start,end}=require("../services/registrationDay").registrationDay(now);
    const onDay=value=>value&&new Date(value)>=start&&new Date(value)<end;
    const registrationsToday=this.tables.cyclothon_registrations.filter(row=>onDay(row.created_at)).length;
    const confirmedToday=this.tables.cyclothon_registrations.filter(row=>row.payment_status==='paid'&&['approved','checked_in'].includes(row.status)&&onDay(row.payment_verified_at)).length;

    const activeOffers = this.tables.event_offers.filter((offer) => {
      if (!offer.active) {
        return false;
      }
      const startsAt = offer.starts_at ? new Date(offer.starts_at) : null;
      const endsAt = offer.ends_at ? new Date(offer.ends_at) : null;
      if (startsAt && startsAt > now) {
        return false;
      }
      if (endsAt && endsAt < now) {
        return false;
      }
      return true;
    }).length;

    return {
      total_registrations: Object.values(statuses).reduce((sum, value) => sum + value, 0),
      approved_registrations: statuses.approved || 0,
      checked_in_registrations: statuses.checked_in || 0,
      registrations_today: registrationsToday,
      confirmed_today: confirmedToday,
      registration_day: day,
      registrations_by_route: routes,
      registrations_by_status: statuses,
      registrations_by_city: Object.entries(cityMap)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([city, count]) => ({ city, count })),
      delegation_count: this.tables.delegations.length,
      delegation_members: this.tables.delegations.reduce(
        (sum, delegation) => sum + delegation.member_count,
        0
      ),
      active_offers: activeOffers,
    };
  }

  async recordPageVisit(payload) {
    this.tables.page_visits.push({ ...payload, created_at: this.now() });
  }

  async getVisitorAnalytics(query = {}) {
    const range = parseVisitorRange(query);
    const grouped = new Map();
    for (const visit of this.tables.page_visits) {
      const date = new Date(visit.created_at);
      if (date < new Date(range.start) || date >= new Date(range.end)) continue;
      const day = date.toISOString().slice(0,10), hour = date.getUTCHours();
      const key = JSON.stringify([day,hour,visit.timezone || null]);
      const bucket = grouped.get(key) || { day, hour, timezone: visit.timezone || null, count: 0 };
      bucket.count += 1; grouped.set(key,bucket);
    }
    return buildVisitorAnalytics([...grouped.values()],range);
  }

  listByCreatedAt(table) {
    return this.tables[table]
      .slice()
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .map((item) => this.clone(item));
  }

  async listOffers() {
    return this.listByCreatedAt("event_offers");
  }

  async listPublicOffers() {
    const now = this.now();
    return this.tables.event_offers
      .filter((offer) => {
        if (!offer.active) {
          return false;
        }
        if (offer.starts_at && new Date(offer.starts_at) > now) {
          return false;
        }
        if (offer.ends_at && new Date(offer.ends_at) < now) {
          return false;
        }
        return true;
      })
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .map((item) => this.clone(item));
  }

  async createOffer(payload) {
    const offer = {
      id: this.nextId("event_offers"),
      created_at: this.now(),
      ...payload,
    };
    this.tables.event_offers.push(offer);
    return this.clone(offer);
  }

  async updateOffer(id, payload) {
    const offer = this.tables.event_offers.find((item) => item.id === id);
    if (!offer) {
      return null;
    }
    Object.assign(offer, payload);
    return this.clone(offer);
  }

  async deleteOffer(id) {
    const index = this.tables.event_offers.findIndex((item) => item.id === id);
    if (index < 0) {
      return false;
    }
    this.tables.event_offers.splice(index, 1);
    return true;
  }

  async listChiefGuests() {
    return this.listByCreatedAt("chief_guests");
  }

  async listPublicChiefGuests() {
    return this.tables.chief_guests
      .filter((item) => item.featured)
      .sort((a, b) => {
        if (a.display_order !== b.display_order) {
          return a.display_order - b.display_order;
        }
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      })
      .map((item) => this.clone(item));
  }

  async createChiefGuest(payload) {
    const guest = {
      id: this.nextId("chief_guests"),
      created_at: this.now(),
      ...payload,
    };
    this.tables.chief_guests.push(guest);
    return this.clone(guest);
  }

  async listOrganizingMembers() {
    return this.tables.organizing_members
      .slice()
      .sort((a, b) => a.display_order - b.display_order || a.id - b.id)
      .map((item) => this.clone(item));
  }

  async listPublicOrganizingMembers() {
    return (await this.listOrganizingMembers()).filter((item) => item.visible);
  }

  async createOrganizingMember(payload) {
    const member = { id: this.nextId("organizing_members"), created_at: this.now(), updated_at: this.now(), ...payload };
    this.tables.organizing_members.push(member);
    return this.clone(member);
  }

  async updateOrganizingMember(id, payload) {
    const member = this.tables.organizing_members.find((item) => item.id === id);
    if (!member) return null;
    Object.assign(member, payload, { updated_at: this.now() });
    return this.clone(member);
  }

  async deleteOrganizingMember(id) {
    const index = this.tables.organizing_members.findIndex((item) => item.id === id);
    if (index < 0) return false;
    this.tables.organizing_members.splice(index, 1);
    return true;
  }

  async seedOrganizingMembers() {
    if (this.tables.organizing_members.length > 0) return;
    const members = [
      ["Rajiv Khanna", "President, RDCA", "I am proud to help build a safer and stronger cycling culture across the Vindhya region."],
      ["Sunil Singh", "Vice President, RDCA", "Every rider who joins us adds momentum to a healthier, more connected community."],
      ["Vibhu Suri", "Secretary, RDCA", "Good events are built by detail, teamwork, and a shared belief in the road ahead."],
      ["Aman Mishra", "Joint Secretary, RDCA", "NV Cyclothon turns individual effort into a movement the whole region can feel."],
      ["CA Prashant Jain", "Office Bureau, RDCA", "Our goal is simple: make every edition more welcoming, credible, and memorable."],
    ];
    for (const [index, [name, role, message]] of members.entries()) {
      await this.createOrganizingMember({ name, role, message, image_url: null, display_order: index, visible: true });
    }
  }

  async listSponsorshipTiers() {
    return this.tables.sponsorship_tiers.slice().sort((a, b) => a.display_order - b.display_order || a.id - b.id).map((item) => this.clone(item));
  }

  async listPublicSponsorshipTiers() {
    return (await this.listSponsorshipTiers()).filter((item) => item.active);
  }

  async createSponsorshipTier(payload) {
    const tier = { id: this.nextId("sponsorship_tiers"), created_at: this.now(), updated_at: this.now(), ...payload };
    this.tables.sponsorship_tiers.push(tier);
    return this.clone(tier);
  }

  async updateSponsorshipTier(id, payload) {
    const tier = this.tables.sponsorship_tiers.find((item) => item.id === id);
    if (!tier) return null;
    Object.assign(tier, payload, { updated_at: this.now() });
    return this.clone(tier);
  }

  async deleteSponsorshipTier(id) {
    const index = this.tables.sponsorship_tiers.findIndex((item) => item.id === id);
    if (index < 0) return false;
    this.tables.sponsorship_tiers.splice(index, 1);
    return true;
  }

  async seedSponsorshipTiers() {
    if (this.tables.sponsorship_tiers.length > 0) return;
    const tiers = [
      ["Title Sponsor", 50000000, "1 available", "Largest logo on jersey, start/finish arch, bibs, website and press backdrop.", 10],
      ["Powered By Sponsor", 25000000, "2 available", "Large logo on jersey, website, stage backdrop and event collateral.", 5],
      ["Associate Sponsor", 10000000, "4-6 available", "Logo on jersey sleeves, banners, signage and website.", 3],
      ["Supporting Partner", 5000000, "Multiple", "Logo on event signage and website.", 2],
      ["Hydration / Medical Partner", 5000000, "Category exclusive", "Branding at water stations, medical booth and ambulance support.", 0],
      ["Media Partner", 0, "In-kind exclusive", "Exclusive media rights and logo on media backdrops.", 0],
    ];
    for (const [index, [name, amount_paise, availability, benefits, complimentary_entries]] of tiers.entries()) {
      await this.createSponsorshipTier({ name, amount_paise, availability, benefits, complimentary_entries, active: true, display_order: index });
    }
  }

  async updateChiefGuest(id, payload) {
    const guest = this.tables.chief_guests.find((item) => item.id === id);
    if (!guest) {
      return null;
    }
    Object.assign(guest, payload);
    return this.clone(guest);
  }

  async deleteChiefGuest(id) {
    const index = this.tables.chief_guests.findIndex((item) => item.id === id);
    if (index < 0) {
      return false;
    }
    this.tables.chief_guests.splice(index, 1);
    return true;
  }

  async listGalleryItems() {
    return this.tables.gallery_items
      .slice()
      .sort((a, b) => a.display_order - b.display_order || a.id - b.id)
      .map((item) => this.clone(item));
  }

  async listPublicGalleryItems() {
    return (await this.listGalleryItems()).filter((item) => item.featured);
  }

  async createGalleryItem(payload) {
    const item = {
      id: this.nextId("gallery_items"),
      created_at: this.now(),
      updated_at: this.now(),
      title: "",
      caption: "",
      category: "Event",
      image_url: "",
      display_order: 0,
      featured: true,
      ...payload,
    };
    this.tables.gallery_items.push(item);
    return this.clone(item);
  }

  async updateGalleryItem(id, payload) {
    const item = this.tables.gallery_items.find((x) => x.id === id);
    if (!item) return null;
    Object.assign(item, payload, { updated_at: this.now() });
    return this.clone(item);
  }

  async deleteGalleryItem(id) {
    const index = this.tables.gallery_items.findIndex((x) => x.id === id);
    if (index < 0) return false;
    this.tables.gallery_items.splice(index, 1);
    return true;
  }

  async seedGalleryItems() {
    if (this.tables.gallery_items.length > 0) return;
    const { DEFAULT_GALLERY_ITEMS } = require("../constants");
    for (const item of DEFAULT_GALLERY_ITEMS) {
      await this.createGalleryItem(item);
    }
  }

  async listDelegations() {
    return this.listByCreatedAt("delegations");
  }

  async createDelegation(payload) {
    const delegation = {
      id: this.nextId("delegations"),
      created_at: this.now(),
      ...payload,
    };
    this.tables.delegations.push(delegation);
    return this.clone(delegation);
  }

  async updateDelegation(id, payload) {
    const delegation = this.tables.delegations.find((item) => item.id === id);
    if (!delegation) {
      return null;
    }
    Object.assign(delegation, payload);
    return this.clone(delegation);
  }

  async deleteDelegation(id) {
    const index = this.tables.delegations.findIndex((item) => item.id === id);
    if (index < 0) {
      return false;
    }
    this.tables.delegations.splice(index, 1);
    return true;
  }

  async createUploadRecord(payload) {
    const record = {
      id: this.nextId("wholesale_uploads"),
      created_at: this.now(),
      ...payload,
    };
    this.tables.wholesale_uploads.push(record);
    return this.clone(record);
  }

  async getSiteSettings() {
    const data = { ...this.siteSettings };
    if (this.config?.registrationOpen !== undefined) {
      data.registration_open = this.config.registrationOpen;
    }
    if (this.config?.partnerApplicationsOpen !== undefined) {
      data.partner_applications_open = this.config.partnerApplicationsOpen;
    }
    if (this.config?.vendorApplicationsOpen !== undefined) {
      data.vendor_applications_open = this.config.vendorApplicationsOpen;
    }
    data.registration_tentative_date =
      this.config?.registrationTentativeDate ||
      data.registration_tentative_date ||
      "Upcoming Monday at 10:00 AM";
    return this.clone(data);
  }

  getRegistrationOperations() {
    const settings = this.siteSettings;
    const counts = activeSeatCounts(this.tables.cyclothon_registrations, new Date(this.now()));
    const normalized = { ...settings, event_capacity: effectiveEventCapacity(settings), race_categories: mergeRaceCategories(settings.race_categories) };
    return this.clone({
      settings: {
        event_capacity: normalized.event_capacity,
        early_bird_limit: settings.early_bird_limit,
        early_bird_enabled: settings.early_bird_enabled !== false,
        event_date: settings.event_date,
        race_categories: normalized.race_categories,
      },
      availability: buildRegistrationAvailability(normalized, counts, new Date(this.now())),
    });
  }

  updateRegistrationOperations(patch) {
    const current = this.siteSettings;
    const categories = { ...(current.race_categories || RACE_CATEGORIES) };
    for (const [name, fields] of Object.entries(patch.race_categories || {})) {
      if (!categories[name]) throw new ValidationError(`Unknown race category: ${name}`);
      categories[name] = { ...categories[name], ...fields };
    }
    const next = mergeSiteSettings(current, { ...patch, race_categories: categories });
    next.event_capacity = patch.event_capacity ?? effectiveEventCapacity(current);
    const counts = activeSeatCounts(this.tables.cyclothon_registrations, new Date(this.now()));
    if (next.event_capacity < counts.occupied) {
      throw new ConflictError(`Event capacity cannot be lower than the ${counts.occupied} occupied places`);
    }
    for (const [name, category] of Object.entries(next.race_categories)) {
      const occupied = counts.byCategory[name]?.occupied || 0;
      if (category.capacity < occupied) throw new ConflictError(`${name} capacity cannot be lower than its ${occupied} occupied places`);
      if (category.capacity > next.event_capacity) throw new ValidationError(`${name} capacity cannot exceed the event capacity`);
    }
    this.siteSettings = next;
    return this.clone({
      settings: {
        event_capacity: next.event_capacity,
        early_bird_limit: next.early_bird_limit,
        early_bird_enabled: next.early_bird_enabled !== false,
        event_date: next.event_date,
        race_categories: next.race_categories,
      },
      availability: buildRegistrationAvailability(next, counts, new Date(this.now())),
    });
  }

  async updateSiteSettings(patch, expectedUpdatedAt = null) {
    if (expectedUpdatedAt && this.siteSettings.updated_at !== expectedUpdatedAt) throw new ConflictError("Website settings changed. Reload the latest version before publishing.");
    const previousRevision = Date.parse(this.siteSettings.updated_at) || 0;
    this.siteSettings = mergeSiteSettings(this.siteSettings, patch || {});
    this.siteSettings.updated_at = new Date(Math.max(this.now().getTime(),previousRevision+1)).toISOString();
    return this.clone(this.siteSettings);
  }

  async listVolunteerAccounts() {
    return this.tables.volunteer_accounts
      .slice()
      .sort((a, b) => a.volunteer_id.localeCompare(b.volunteer_id))
      .map((account) => this.clone(account));
  }

  async getVolunteerAccount(volunteerId) {
    const normalized = String(volunteerId || "").trim().toLowerCase();
    return this.clone(
      this.tables.volunteer_accounts.find((account) => account.volunteer_id === normalized) || null
    );
  }

  async getVolunteerAccountById(id) {
    return this.clone(
      this.tables.volunteer_accounts.find((account) => account.id === Number(id)) || null
    );
  }

  async hasActiveVolunteerAccounts() {
    return this.tables.volunteer_accounts.some((account) => account.active);
  }

  async createVolunteerAccount(payload) {
    const volunteerId = String(payload.volunteer_id || "").trim().toLowerCase();
    if (this.tables.volunteer_accounts.some((account) => account.volunteer_id === volunteerId)) {
      throw new ConflictError("Volunteer ID is already in use");
    }
    const record = {
      id: this.nextId("volunteer_accounts"),
      volunteer_id: volunteerId,
      display_name: payload.display_name,
      password_hash: payload.password_hash,
      email: payload.email || null,
      phone: payload.phone || null,
      role: payload.role || "Check-in Desk",
      organization: payload.organization || null,
      certificate_status: payload.certificate_status || "not_issued",
      certificate_sent_at: payload.certificate_sent_at || null,
      credentials_sent_at: payload.credentials_sent_at || null,
      active: true,
      created_at: this.now().toISOString(),
      updated_at: this.now().toISOString(),
    };
    this.tables.volunteer_accounts.push(record);
    return this.clone(record);
  }

  async updateVolunteerAccount(id, patch) {
    const account = this.tables.volunteer_accounts.find((item) => item.id === Number(id));
    if (!account) return null;
    if (patch.display_name !== undefined) account.display_name = patch.display_name;
    if (patch.password_hash !== undefined) account.password_hash = patch.password_hash;
    if (patch.active !== undefined) account.active = Boolean(patch.active);
    if (patch.email !== undefined) account.email = patch.email;
    if (patch.phone !== undefined) account.phone = patch.phone;
    if (patch.role !== undefined) account.role = patch.role;
    if (patch.organization !== undefined) account.organization = patch.organization;
    if (patch.certificate_status !== undefined) account.certificate_status = patch.certificate_status;
    if (patch.certificate_sent_at !== undefined) account.certificate_sent_at = patch.certificate_sent_at;
    if (patch.credentials_sent_at !== undefined) account.credentials_sent_at = patch.credentials_sent_at;
    account.updated_at = this.now().toISOString();
    return this.clone(account);
  }

  async createCommunityPost(payload) {
    const record = {
      id: this.nextId("community_posts"),
      name: payload.name,
      message: payload.message,
      image_key: payload.image_key || null,
      image_content_type: payload.image_content_type || null,
      image_size_bytes: payload.image_size_bytes || null,
      status: "pending",
      submitted_ip: payload.submitted_ip || null,
      submitted_user_agent: payload.submitted_user_agent || null,
      created_at: this.now().toISOString(),
      moderated_at: null,
      moderated_by: null,
      moderation_reason: null,
    };
    this.tables.community_posts.push(record);
    return this.clone(record);
  }

  async countCommunityPostsForIpSince(ip, sinceIso) {
    if (!ip) return 0;
    const since = new Date(sinceIso).getTime();
    return this.tables.community_posts.filter(
      (post) => post.submitted_ip === ip && new Date(post.created_at).getTime() >= since
    ).length;
  }

  async listApprovedCommunityPosts(limit = 60) {
    const rows = this.tables.community_posts
      .filter((post) => post.status === "approved")
      .sort((a, b) => new Date(b.moderated_at || b.created_at) - new Date(a.moderated_at || a.created_at))
      .slice(0, limit);
    return rows.map((row) => this.clone(row));
  }

  async countApprovedCommunityPosts() {
    return this.tables.community_posts.filter((p) => p.status === "approved").length;
  }

  async listPendingCommunityPosts(limit = 100) {
    const rows = this.tables.community_posts
      .filter((post) => post.status === "pending")
      .sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
      .slice(0, limit);
    return rows.map((row) => this.clone(row));
  }

  async getCommunityPostById(id) {
    return this.clone(
      this.tables.community_posts.find((post) => post.id === Number(id)) || null
    );
  }

  async getCommunityPostByImageKey(key) {
    return this.clone(
      this.tables.community_posts.find((post) => post.image_key === String(key)) || null
    );
  }

  async moderateCommunityPost(id, { status, moderator, reason }) {
    const post = this.tables.community_posts.find((p) => p.id === Number(id));
    if (!post) throw new NotFoundError("Community post not found");
    if (!["approved", "rejected"].includes(status)) {
      throw new ValidationError("Invalid moderation status");
    }
    post.status = status;
    post.moderated_at = this.now().toISOString();
    post.moderated_by = moderator || null;
    post.moderation_reason = reason || null;
    return this.clone(post);
  }

  async listCommunityPostsByStatus(status, limit = 100) {
    let rows = this.tables.community_posts;
    if (status && status !== "all") {
      rows = rows.filter((post) => post.status === status);
    }
    rows = rows
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .slice(0, limit);
    return rows.map((row) => this.clone(row));
  }

  async deleteCommunityPost(id) {
    const index = this.tables.community_posts.findIndex((p) => p.id === Number(id));
    if (index === -1) return null;
    const [removed] = this.tables.community_posts.splice(index, 1);
    return this.clone(removed);
  }


  // --- Sponsorship Tiers Helper ---

  async getSponsorshipTierById(id) {
    const tier = this.tables.sponsorship_tiers.find((item) => item.id === Number(id));
    return tier ? this.clone(tier) : null;
  }

  // --- Partner Applications ---

  generatePartnerApplicationNumber() {
    return `NV-26-P-${Math.floor(10000 + Math.random() * 90000)}`;
  }

  generateVendorApplicationNumber() {
    return `NV-26-V-${Math.floor(10000 + Math.random() * 90000)}`;
  }

  async createPartnerApplication(payload) {
    const partnerId = this.nextId("partner_applications");
    const appNumber = payload.application_number || this.generatePartnerApplicationNumber();
    const partner = {
      id: partnerId,
      application_number: appNumber,
      company_name: payload.company_name,
      brand_name: payload.brand_name || payload.company_name,
      business_type: payload.business_type || 'Corporate',
      contact_name: payload.contact_name,
      designation: payload.designation || null,
      email: payload.email,
      phone: payload.phone,
      website: payload.website || null,
      gst_number: payload.gst_number || null,
      pan_number: payload.pan_number || null,
      address: payload.address || null,
      city: payload.city || null,
      state: payload.state || null,
      pincode: payload.pincode || null,
      sponsorship_tier_id: payload.sponsorship_tier_id || null,
      package_name: payload.package_name || payload.selected_package || null,
      partnership_type: payload.partnership_type || 'Cash Sponsorship',
      proposed_value: payload.proposed_value || null,
      custom_description: payload.custom_description || payload.message || null,
      brand_tagline: payload.brand_tagline || null,
      brand_description: payload.brand_description || null,
      industry: payload.industry || null,
      social_links: payload.social_links || {},
      logo_key: payload.logo_key || null,
      logo_content_type: payload.logo_content_type || null,
      logo_size_bytes: payload.logo_size_bytes || null,
      activation_options: payload.activation_options || [],
      activation_description: payload.activation_description || null,
      visibility_interests: payload.visibility_interests || [],
      status: payload.status || 'SUBMITTED',
      payment_status: payload.payment_status || 'PENDING',
      application_fee_paise: payload.application_fee_paise || 0,
      payment_order_id: payload.payment_order_id || payload.order_id || null,
      payment_id: null,
      payment_signature: null,
      payment_verified_at: null,
      reviewed_by: null,
      reviewed_at: null,
      approved_at: null,
      review_notes: null,
      created_at: this.now(),
      updated_at: this.now(),
    };
    this.tables.partner_applications.push(partner);

    const defaultDeliverables = [
      'Logo on Official Website',
      'Logo on Social Media Announcement',
      'Event Signage Placement',
      'Certificate of Partnership',
    ];
    if (Array.isArray(payload.visibility_interests) && payload.visibility_interests.length > 0) {
      for (const item of payload.visibility_interests) {
        if (!defaultDeliverables.includes(`Branding: ${item}`)) {
          defaultDeliverables.push(`Branding: ${item}`);
        }
      }
    }
    for (const d of defaultDeliverables) {
      this.tables.partner_deliverables.push({
        id: this.nextId("partner_deliverables"),
        partner_id: partnerId,
        deliverable_type: d,
        status: 'PENDING',
        notes: null,
        completed_at: null,
        created_at: this.now(),
      });
    }

    return this.clone(partner);
  }

  async listPartnerApplications(options = {}) {
    let status = null;
    let search = null;
    let limit = null;
    if (typeof options === 'string') {
      status = options;
    } else if (options && typeof options === 'object') {
      status = options.status || null;
      search = options.search || null;
      limit = Number.isInteger(Number(options.limit)) && Number(options.limit) > 0 ? Math.min(Number(options.limit), 100) : null;
    }

    let list = this.tables.partner_applications.slice();
    if (status && status !== 'all') {
      list = list.filter((p) => p.status === status);
    }
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter((p) =>
        (p.company_name && p.company_name.toLowerCase().includes(q)) ||
        (p.contact_name && p.contact_name.toLowerCase().includes(q)) ||
        (p.email && p.email.toLowerCase().includes(q)) ||
        (p.phone && p.phone.includes(q)) ||
        (p.application_number && p.application_number.toLowerCase().includes(q))
      );
    }
    list.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    if (limit) list = list.slice(0, limit);
    return list.map((item) => {
      const cloned = this.clone(item);
      const tier = this.tables.sponsorship_tiers.find((t) => t.id === cloned.sponsorship_tier_id);
      cloned.tier_name = tier?.name || cloned.package_name || null;
      return cloned;
    });
  }

  async getPartnerApplicationById(id) {
    const partner = this.tables.partner_applications.find((p) => p.id === Number(id));
    if (!partner) return null;
    const cloned = this.clone(partner);
    const tier = this.tables.sponsorship_tiers.find((t) => t.id === cloned.sponsorship_tier_id);
    cloned.tier_name = tier?.name || cloned.package_name || null;
    return cloned;
  }

  async getPartnerApplicationByNumber(appNum) {
    const partner = this.tables.partner_applications.find((p) => p.application_number === appNum);
    if (!partner) return null;
    const cloned = this.clone(partner);
    const tier = this.tables.sponsorship_tiers.find((t) => t.id === cloned.sponsorship_tier_id);
    cloned.tier_name = tier?.name || cloned.package_name || null;
    return cloned;
  }

  async updatePartnerApplicationStatus(id, { status, reviewer, notes }) {
    const partner = this.tables.partner_applications.find((p) => p.id === Number(id));
    if (!partner) return null;
    partner.status = status;
    partner.reviewed_by = reviewer || 'admin';
    partner.review_notes = notes || null;
    partner.reviewed_at = this.now();
    if (String(status).toUpperCase() === 'APPROVED') {
      partner.approved_at = this.now();
    }
    partner.updated_at = this.now();
    return this.clone(partner);
  }

  async verifyPartnerPayment(id, { paymentId, signature }) {
    const partner = this.tables.partner_applications.find((p) => p.id === Number(id));
    if (!partner) return null;
    partner.payment_status = 'PAYMENT_VERIFIED';
    partner.status = 'PAYMENT_VERIFIED';
    partner.payment_id = paymentId;
    partner.payment_signature = signature;
    partner.payment_verified_at = this.now();
    partner.updated_at = this.now();
    return this.clone(partner);
  }

  async listApprovedPartners() {
    const approved = this.tables.partner_applications
      .filter((p) => p.status === 'APPROVED' || p.status === 'EVENT_READY' || p.status === 'COMPLETED')
      .map((p) => {
        const tier = this.tables.sponsorship_tiers.find((t) => t.id === p.sponsorship_tier_id);
        return {
          id: p.id,
          application_number: p.application_number,
          company_name: p.company_name,
          brand_name: p.brand_name || p.company_name,
          logo_key: p.logo_key,
          website: p.website,
          sponsorship_tier_id: p.sponsorship_tier_id,
          tier_name: tier?.name || p.package_name || 'Partner',
          display_order: tier?.display_order ?? 99,
        };
      });
    approved.sort((a, b) => a.display_order - b.display_order);
    return approved;
  }

  async listPartnerDeliverables(partnerId) {
    return this.tables.partner_deliverables
      .filter((d) => d.partner_id === Number(partnerId))
      .map(this.clone);
  }

  async updatePartnerDeliverable(deliverableId, { status, notes }) {
    const item = this.tables.partner_deliverables.find((d) => d.id === Number(deliverableId));
    if (!item) return null;
    item.status = status;
    if (notes !== undefined) item.notes = notes;
    if (String(status).toUpperCase() === 'COMPLETED') {
      item.completed_at = this.now();
    }
    return this.clone(item);
  }

  // --- Vendor Applications ---

  async createVendorApplication(payload) {
    const appNumber = payload.application_number || this.generateVendorApplicationNumber();
    const vendor = {
      id: this.nextId("vendor_applications"),
      application_number: appNumber,
      business_name: payload.business_name,
      representative_name: payload.representative_name || payload.contact_name,
      contact_name: payload.contact_name || payload.representative_name,
      email: payload.email,
      phone: payload.phone,
      category: payload.category,
      gst_number: payload.gst_number || null,
      pan_number: payload.pan_number || null,
      address: payload.address || null,
      city: payload.city || null,
      state: payload.state || null,
      pincode: payload.pincode || null,
      products_services: payload.products_services || payload.description,
      description: payload.description,
      space_requirement: payload.space_requirement || null,
      electricity_required: Boolean(payload.electricity_required),
      water_required: Boolean(payload.water_required),
      furniture_required: Boolean(payload.furniture_required),
      branding_support_required: Boolean(payload.branding_support_required),
      vehicle_access_required: Boolean(payload.vehicle_access_required),
      staff_count: Number(payload.staff_count) || 1,
      document_key: payload.document_key || null,
      document_content_type: payload.document_content_type || null,
      document_size_bytes: payload.document_size_bytes || null,
      documents: payload.documents || [],
      status: payload.status || 'SUBMITTED',
      payment_status: payload.payment_status || 'PENDING',
      stall_fee_paise: payload.stall_fee_paise || 0,
      payment_order_id: payload.payment_order_id || payload.order_id || null,
      payment_id: null,
      payment_signature: null,
      payment_verified_at: null,
      reviewed_by: null,
      reviewed_at: null,
      approved_at: null,
      review_notes: null,
      created_at: this.now(),
      updated_at: this.now(),
    };
    this.tables.vendor_applications.push(vendor);
    return this.clone(vendor);
  }

  async listVendorApplications(options = {}) {
    let status = null;
    let search = null;
    let limit = null;
    if (typeof options === 'string') {
      status = options;
    } else if (options && typeof options === 'object') {
      status = options.status || null;
      search = options.search || null;
      limit = Number.isInteger(Number(options.limit)) && Number(options.limit) > 0 ? Math.min(Number(options.limit), 100) : null;
    }

    let list = this.tables.vendor_applications.slice();
    if (status && status !== 'all') {
      list = list.filter((v) => v.status === status);
    }
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter((v) =>
        (v.business_name && v.business_name.toLowerCase().includes(q)) ||
        (v.representative_name && v.representative_name.toLowerCase().includes(q)) ||
        (v.email && v.email.toLowerCase().includes(q)) ||
        (v.phone && v.phone.includes(q)) ||
        (v.application_number && v.application_number.toLowerCase().includes(q)) ||
        (v.category && v.category.toLowerCase().includes(q))
      );
    }
    list.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    if (limit) list = list.slice(0, limit);
    return list.map(this.clone);
  }

  async getVendorApplicationById(id) {
    const vendor = this.tables.vendor_applications.find((v) => v.id === Number(id));
    return vendor ? this.clone(vendor) : null;
  }

  async getVendorApplicationByNumber(appNum) {
    const vendor = this.tables.vendor_applications.find((v) => v.application_number === appNum);
    return vendor ? this.clone(vendor) : null;
  }

  async updateVendorApplicationStatus(id, { status, reviewer, notes }) {
    const vendor = this.tables.vendor_applications.find((v) => v.id === Number(id));
    if (!vendor) return null;
    vendor.status = status;
    vendor.reviewed_by = reviewer || 'admin';
    vendor.review_notes = notes || null;
    vendor.reviewed_at = this.now();
    if (String(status).toUpperCase() === 'APPROVED') {
      vendor.approved_at = this.now();
    }
    vendor.updated_at = this.now();
    return this.clone(vendor);
  }

  async verifyVendorPayment(id, { paymentId, signature }) {
    const vendor = this.tables.vendor_applications.find((v) => v.id === Number(id));
    if (!vendor) return null;
    vendor.payment_status = 'PAYMENT_VERIFIED';
    vendor.payment_id = paymentId;
    vendor.payment_signature = signature;
    vendor.payment_verified_at = this.now();
    vendor.updated_at = this.now();
    return this.clone(vendor);
  }

  async getPartnerVendorAnalytics() {
    const partnerStatus = {};
    for (const p of this.tables.partner_applications) {
      partnerStatus[p.status] = (partnerStatus[p.status] || 0) + 1;
    }
    const vendorStatus = {};
    for (const v of this.tables.vendor_applications) {
      vendorStatus[v.status] = (vendorStatus[v.status] || 0) + 1;
    }
    return {
      partners: Object.entries(partnerStatus).map(([status, count]) => ({ status, count })),
      vendors: Object.entries(vendorStatus).map(([status, count]) => ({ status, count })),
    };
  }

  async cleanupExpiredPendingRegistrations(ttlMinutes = 30) {
    const cutoff = new Date(Date.now() - ttlMinutes * 60 * 1000);
    const expired = this.tables.cyclothon_registrations.filter(
      (item) =>
        item.status === "pending" &&
        item.payment_status === "pending" &&
        !item.payment_order_id &&
        new Date(item.created_at) < cutoff
    );
    this.tables.cyclothon_registrations = this.tables.cyclothon_registrations.filter(
      (item) => !expired.includes(item)
    );
    return expired.map((item) => ({ id: item.id, email: item.email }));
  }

  async deleteAdminRecords(entity, ids) {
    const tableByEntity = {
      volunteer: "volunteer_accounts",
      community: "community_posts",
      offer: "event_offers",
      guest: "chief_guests",
      member: "organizing_members",
      delegation: "delegations",
      registration: "cyclothon_registrations",
      partner: "partner_applications",
      vendor: "vendor_applications",
      gallery: "gallery_items",
    };
    const table = tableByEntity[entity];
    if (!table) throw new ValidationError("Unsupported record type for deletion");
    const requested = [...new Set(ids.map(Number))];
    const mediaKeys = [];
    const deletable = (item) => {
      if (entity === "registration") {
        return item.payment_status !== "paid" && !item.payment_order_id && !["approved", "checked_in"].includes(item.status);
      }
      if (entity === "partner" || entity === "vendor") {
        return !["PAID", "PAYMENT_VERIFIED", "SUCCESS"].includes(String(item.payment_status).toUpperCase()) &&
          !item.payment_id && !item.reviewed_at &&
          !["APPROVED", "EVENT_READY", "COMPLETED"].includes(String(item.status).toUpperCase());
      }
      if (entity === "volunteer") {
        return item.certificate_status !== "issued" && !item.credentials_sent_at;
      }
      if (entity === "delegation") {
        return item.status === "invited";
      }
      return true;
    };
    const found = this.tables[table].filter((item) => requested.includes(Number(item.id)) && deletable(item));
    for (const item of found) {
      if (entity === "community" && item.image_key) mediaKeys.push(item.image_key);
      if (entity === "partner") {
        this.tables.partner_brand_assets = this.tables.partner_brand_assets.filter((child) => child.partner_id !== item.id);
        this.tables.partner_deliverables = this.tables.partner_deliverables.filter((child) => child.partner_id !== item.id);
        this.tables.partner_payments = this.tables.partner_payments.filter((child) => child.partner_id !== item.id);
      }
      if (entity === "registration") {
        this.tables.volunteer_checkin_logs = this.tables.volunteer_checkin_logs.filter((child) => child.registration_id !== item.id);
        this.tables.rider_passes = this.tables.rider_passes.filter((child) => child.registration_id !== item.id);
        this.tables.participation_certificates = this.tables.participation_certificates.filter((child) => child.registration_id !== item.id);
        this.tables.registration_email_deliveries = this.tables.registration_email_deliveries.filter((child) => child.registration_id !== item.id);
      }
      this.tables[table] = this.tables[table].filter((record) => record !== item);
    }
    const deleted = found.map((item) => Number(item.id));
    return { deleted, skipped: requested.filter((id) => !deleted.includes(id)), mediaKeys };
  }

  async getFinanceSummary() {
    const settings = this.tables.site_settings || defaultSiteSettings();
    const budget = settings.event_budget || DEFAULT_EVENT_BUDGET;
    return calculateFinancialTotals(this.tables.cyclothon_registrations, budget);
  }

  async updateEventBudget(payload, expectedUpdatedAt = null) {
    if (!this.tables.site_settings) {
      this.tables.site_settings = defaultSiteSettings();
    }
    const currentBudget = this.tables.site_settings.event_budget || DEFAULT_EVENT_BUDGET;
    if ((expectedUpdatedAt || null) !== (currentBudget.updated_at || null)) {
      throw new ConflictError("This budget was updated by another administrator. Reload before saving.");
    }
    const updatedBudget = {
      ...currentBudget,
      ...payload,
      updated_at: new Date(Math.max(this.now().getTime(),(Date.parse(currentBudget.updated_at)||0)+1)).toISOString(),
    };
    this.tables.site_settings.event_budget = updatedBudget;
    return this.getFinanceSummary();
  }

  async recordAiFeedback(data) {
    if (!this.tables.ai_feedbacks) {
      this.tables.ai_feedbacks = [];
    }
    const id = `fb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const nowIso = this.now().toISOString();
    const item = {
      id,
      rating: data.rating,
      reason: data.reason || null,
      comments: data.comments || null,
      message_id: data.message_id || null,
      conversation_id: data.conversation_id || null,
      created_at: nowIso,
      updated_at: nowIso,
    };
    const existingIndex = this.tables.ai_feedbacks.findIndex(
      (f) => f.message_id && f.message_id === item.message_id && f.conversation_id === item.conversation_id
    );
    if (existingIndex >= 0) {
      this.tables.ai_feedbacks[existingIndex] = {
        ...this.tables.ai_feedbacks[existingIndex],
        rating: item.rating,
        reason: item.reason,
        comments: item.comments,
        updated_at: nowIso,
      };
      return this.tables.ai_feedbacks[existingIndex];
    }
    this.tables.ai_feedbacks.push(item);
    return item;
  }

  async listAiConversations(ownerId = "admin", { retentionDays = 4 } = {}) {
    if (!this.tables.ai_conversations) this.tables.ai_conversations = [];
    if (!this.tables.ai_messages) this.tables.ai_messages = [];

    const cutoff = new Date(this.now().getTime() - retentionDays * 24 * 60 * 60 * 1000);

    return this.tables.ai_conversations
      .filter((c) => c.owner_id === ownerId && !c.archived && new Date(c.last_activity_at) >= cutoff)
      .sort((a, b) => new Date(b.last_activity_at) - new Date(a.last_activity_at))
      .map((c) => {
        const msgs = this.tables.ai_messages.filter((m) => m.conversation_id === c.id);
        const lastMsg = msgs[msgs.length - 1];
        return {
          id: c.id,
          title: c.title,
          created_at: c.created_at,
          updated_at: c.updated_at,
          last_activity_at: c.last_activity_at,
          message_count: msgs.length,
          last_message_preview: lastMsg ? lastMsg.content.slice(0, 80) : "",
        };
      });
  }

  async getAiConversation(id, ownerId = "admin") {
    if (!this.tables.ai_conversations) this.tables.ai_conversations = [];
    if (!this.tables.ai_messages) this.tables.ai_messages = [];
    if (!this.tables.ai_feedbacks) this.tables.ai_feedbacks = [];

    const conv = this.tables.ai_conversations.find((c) => c.id === id && c.owner_id === ownerId && !c.archived);
    if (!conv) return null;

    const messages = this.tables.ai_messages
      .filter((m) => m.conversation_id === id)
      .sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
      .map((m) => {
        const feedback = this.tables.ai_feedbacks.find((f) => f.message_id === m.id);
        return {
          ...m,
          feedback: feedback || null,
        };
      });

    return {
      ...conv,
      messages,
    };
  }

  async createAiConversation({ id, ownerId = "admin", title = "New Operations Thread" }) {
    if (!this.tables.ai_conversations) this.tables.ai_conversations = [];
    const convId = id || `conv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const nowIso = this.now().toISOString();
    const conv = {
      id: convId,
      owner_id: ownerId,
      title: title || "New Operations Thread",
      created_at: nowIso,
      updated_at: nowIso,
      last_activity_at: nowIso,
      archived: false,
    };
    this.tables.ai_conversations.push(conv);
    return conv;
  }

  async saveAiMessage({ id, conversationId, role, content, status = "completed", errorMessage = null, ragCitations = [] }) {
    if (!this.tables.ai_conversations) this.tables.ai_conversations = [];
    if (!this.tables.ai_messages) this.tables.ai_messages = [];

    const msgId = id || `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const nowIso = this.now().toISOString();

    const msg = {
      id: msgId,
      conversation_id: conversationId,
      role,
      content,
      status,
      error_message: errorMessage || null,
      rag_citations: ragCitations || [],
      created_at: nowIso,
    };
    this.tables.ai_messages.push(msg);

    const conv = this.tables.ai_conversations.find((c) => c.id === conversationId);
    if (conv) {
      conv.last_activity_at = nowIso;
      conv.updated_at = nowIso;
      if (role === "user" && (!conv.title || conv.title === "New Operations Thread")) {
        conv.title = content.slice(0, 50).trim() || "Operations Inquiry";
      }
    }

    return msg;
  }

  async clearAiConversation(id, ownerId = "admin") {
    if (!this.tables.ai_conversations) return false;
    const conv = this.tables.ai_conversations.find((c) => c.id === id && c.owner_id === ownerId);
    if (!conv) return false;

    if (this.tables.ai_messages) {
      this.tables.ai_messages = this.tables.ai_messages.filter((m) => m.conversation_id !== id);
    }
    if (this.tables.ai_feedbacks) {
      this.tables.ai_feedbacks = this.tables.ai_feedbacks.filter((f) => f.conversation_id !== id);
    }
    conv.last_activity_at = this.now().toISOString();
    conv.updated_at = this.now().toISOString();
    return true;
  }

  async deleteAiConversation(id, ownerId = "admin") {
    if (!this.tables.ai_conversations) return false;
    const initialLen = this.tables.ai_conversations.length;
    this.tables.ai_conversations = this.tables.ai_conversations.filter(
      (c) => !(c.id === id && c.owner_id === ownerId)
    );
    if (this.tables.ai_conversations.length === initialLen) return false;

    if (this.tables.ai_messages) {
      this.tables.ai_messages = this.tables.ai_messages.filter((m) => m.conversation_id !== id);
    }
    if (this.tables.ai_feedbacks) {
      this.tables.ai_feedbacks = this.tables.ai_feedbacks.filter((f) => f.conversation_id !== id);
    }
    return true;
  }

  async updateAiMessageStatus(messageId, status, errorMessage = null, partialContent = null) {
    if (!this.tables.ai_messages) return null;
    const msg = this.tables.ai_messages.find((m) => m.id === messageId);
    if (!msg) return null;
    msg.status = status;
    if (errorMessage) msg.error_message = errorMessage;
    if (partialContent) msg.content = partialContent;
    return msg;
  }

  async cleanupExpiredAiConversations(retentionDays = 4) {
    if (!this.tables.ai_conversations) return 0;
    const cutoff = new Date(this.now().getTime() - retentionDays * 24 * 60 * 60 * 1000);
    const expired = this.tables.ai_conversations.filter((c) => new Date(c.last_activity_at) < cutoff);
    const expiredIds = new Set(expired.map((c) => c.id));

    this.tables.ai_conversations = this.tables.ai_conversations.filter((c) => !expiredIds.has(c.id));
    if (this.tables.ai_messages) {
      this.tables.ai_messages = this.tables.ai_messages.filter((m) => !expiredIds.has(m.conversation_id));
    }
    if (this.tables.ai_feedbacks) {
      this.tables.ai_feedbacks = this.tables.ai_feedbacks.filter((f) => !expiredIds.has(f.conversation_id));
    }
    return expiredIds.size;
  }
}

module.exports = {
  MockRepository,
  SITE_SECTIONS,
  defaultSiteSettings,
  mergeSiteSettings,
};
