const { z } = require("zod");
const { ValidationError } = require("../errors");
const { DELEGATION_STATUSES, REGISTRATION_STATUSES, RACE_CATEGORIES } = require("../constants");

const EMAIL_PATTERN = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
const INDIAN_MOBILE_PATTERN = /^[6-9]\d{9}$/;

function normalizeIndianMobile(value) {
  const compact = String(value).replace(/[\s()\-]/g, "");
  if (compact.startsWith("+91")) {
    const local = compact.slice(3);
    if (!INDIAN_MOBILE_PATTERN.test(local)) {
      throw new ValidationError("Enter a valid 10-digit Indian mobile number");
    }
    return `+91${local}`;
  }
  if (compact.startsWith("+")) {
    if (!/^\+[1-9]\d{6,14}$/.test(compact)) {
      throw new ValidationError("Enter a valid phone number with country code");
    }
    return compact;
  }
  if (!INDIAN_MOBILE_PATTERN.test(compact)) {
    throw new ValidationError("Enter a valid 10-digit mobile number");
  }
  return `+91${compact}`;
}

function normalizeEmail(value) {
  const normalized = String(value).trim().toLowerCase();
  if (!EMAIL_PATTERN.test(normalized)) {
    throw new ValidationError("Enter a valid email address");
  }
  return normalized;
}

function isPrivateOrReservedHost(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");

  if (
    host === "localhost" ||
    host === "metadata.google.internal" ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }

  // IPv4 check
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [b0, b1, b2, b3] = ipv4Match.slice(1).map(Number);
    if (b0 > 255 || b1 > 255 || b2 > 255 || b3 > 255) return true;

    // 0.0.0.0/8
    if (b0 === 0) return true;
    // 10.0.0.0/8 (Private)
    if (b0 === 10) return true;
    // 127.0.0.0/8 (Loopback)
    if (b0 === 127) return true;
    // 169.254.0.0/16 (Link-local / Cloud metadata: 169.254.169.254)
    if (b0 === 169 && b1 === 254) return true;
    // 172.16.0.0/12 (Private)
    if (b0 === 172 && b1 >= 16 && b1 <= 31) return true;
    // 192.168.0.0/16 (Private)
    if (b0 === 192 && b1 === 168) return true;
    // 100.64.0.0/10 (Carrier-grade NAT)
    if (b0 === 100 && b1 >= 64 && b1 <= 127) return true;
  }

  // IPv6 check
  if (
    host === "::1" ||
    host === "::" ||
    host.startsWith("fc00:") ||
    host.startsWith("fd00:") ||
    host.startsWith("fe80:")
  ) {
    return true;
  }

  return false;
}

function isLocalOrInternalMediaPath(path) {
  if (!path || typeof path !== "string") return false;
  const trimmed = path.trim();
  return (
    /^\/api\/(media|content\/profile-media|uploads)(\/[a-zA-Z0-9._-]+)+$/.test(trimmed) ||
    /^\/uploads(\/[a-zA-Z0-9._-]+)+$/.test(trimmed)
  );
}

function extractInternalMediaPath(value) {
  if (!value || typeof value !== "string") return null;
  const trimmed = value.trim();
  if (isLocalOrInternalMediaPath(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (isLocalOrInternalMediaPath(parsed.pathname)) {
      return parsed.pathname;
    }
  } catch {}
  return null;
}

function validateHttpsUrl(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }
  const str = String(value).trim();
  const internalPath = extractInternalMediaPath(str);
  if (internalPath) {
    return internalPath;
  }
  let parsed;
  try {
    parsed = new URL(str);
  } catch {
    throw new ValidationError("Image URLs must use HTTPS and may not include credentials");
  }

  if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) {
    throw new ValidationError("Image URLs must use HTTPS and may not include credentials");
  }
  if (parsed.port && parsed.port !== "443") {
    throw new ValidationError("Image URLs must use standard HTTPS (port 443)");
  }
  if (isPrivateOrReservedHost(parsed.hostname)) {
    throw new ValidationError("Image URLs must point to a public domain, not a local or private network address");
  }
  return parsed.toString();
}

function validateProfileImageUrl(value) {
  if (value === null || value === undefined || value === "") return null;

  const imagePath = String(value).trim();
  const internalPath = extractInternalMediaPath(imagePath);
  if (internalPath) {
    return internalPath;
  }

  return validateHttpsUrl(imagePath);
}

const productCreateSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().trim().min(2).max(160),
  origin: z.string().trim().min(2).max(160),
  price_paise: z.number().int().positive(),
  description: z.string().max(5_000).nullable().optional(),
  image_url: z.string().max(500).nullable().optional(),
  inventory: z.number().int().min(0).default(0),
});

const productUpdateSchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  origin: z.string().trim().min(2).max(160).optional(),
  price_paise: z.number().int().positive().optional(),
  description: z.string().max(5_000).nullable().optional(),
  image_url: z.string().max(500).nullable().optional(),
  inventory: z.number().int().min(0).optional(),
});

const orderCreateSchema = z.object({
  customer_name: z.string().trim().min(2).max(160),
  email: z.string().trim().min(5).max(255),
  phone: z.string().trim().min(8).max(32).optional().nullable(),
  shipping_address: z.string().trim().min(10).max(1_000),
  items: z
    .array(
      z.object({
        product_id: z.number().int().positive(),
        quantity: z.number().int().min(1).max(20),
      })
    )
    .min(1)
    .max(20),
});

// Participant fields are plain text, never HTML. Preserve international names and punctuation.
function safeParticipantText(data, ctx) {
  for (const [key, value] of Object.entries(data)) {
    if (typeof value === "string" && /[<>\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(value)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: "Enter plain text without markup or control characters" });
    }
  }
}

const indianStateSchema = z.string().trim().min(2, "Choose your state or union territory").max(100)
  .transform(value => require("./indianStates").canonicalIndianState(value))
  .refine(Boolean, "Choose a valid Indian state or union territory");

const registrationCreateSchema = z
  .object({
    full_name: z.string().trim().min(2).max(160),
    email: z.string().trim().email("Enter a valid email address").max(255),
    phone: z.string().trim().min(8).max(32)
      .refine(
        (v) => {
          const clean = v.replace(/[\s()\-]/g, "");
          if (clean.startsWith("+91")) {
            return /^[6-9]\d{9}$/.test(clean.slice(3));
          }
          if (clean.startsWith("+")) {
            return /^\+[1-9]\d{6,14}$/.test(clean);
          }
          return /^[6-9]\d{9}$/.test(clean);
        },
        { message: "Enter a valid mobile number" }
      ),
    age: z.number().int().min(5).max(100),
    city: z.string().trim().min(2).max(100),
    address_line1: z.string().trim().min(3, "Enter your house / building and street address").max(200),
    address_line2: z.string().trim().max(200).optional().nullable(),
    state: indianStateSchema,
    postal_code: z.string().trim().regex(/^\d{6}$/, "Enter a valid 6-digit PIN code"),
    gender: z.enum(["Female", "Male", "Non-binary", "Prefer not to say"]),
    ride_category: z.enum(Object.keys(RACE_CATEGORIES)),
    organization_type: z.enum(["School/College", "Corporate", "Cycling Club", "Individual"]).optional().nullable(),
    organization_name: z.string().trim().max(200).optional().nullable(),
    emergency_contact: z.string().trim().min(5).max(160).optional().nullable(),
    t_shirt_size: z.enum(["XS", "S", "M", "L", "XL", "XXL", "N/A"]),
    waiver_accepted: z.boolean(),
    privacy_accepted: z.boolean(),
    guardian_name: z.string().trim().min(2).max(160).optional().nullable(),
    guardian_relationship: z.string().trim().min(2).max(80).optional().nullable(),
    guardian_email: z.string().trim().email().max(255).optional().nullable(),
    guardian_phone: z.string().trim().min(8).max(32).optional().nullable(),
    guardian_consent_accepted: z.literal(false).optional().default(false),
    media_consent_accepted: z.boolean().optional().default(false),
    whatsapp_use_primary: z.boolean().default(true).optional(),
    whatsapp_number: z.string().trim().max(32).optional().nullable(),
    whatsapp_opt_in: z.boolean().optional(),
    email_verification_token: z.string().regex(/^[a-f0-9]{64}$/, "Verify your email address again").optional(),
    expected_fee_paise: z.number().int().min(0).optional().nullable(),
  }).strict().superRefine(safeParticipantText).refine(
    (data) => !data.whatsapp_opt_in || data.whatsapp_use_primary !== false || Boolean(data.whatsapp_number),
    { message: "Enter the WhatsApp number you want to use", path: ["whatsapp_number"] }
  )
  .refine(
    (data) => {
      return (
        !data.organization_type ||
        data.organization_type === "Individual" ||
        Boolean(data.organization_name?.trim())
      );
    },
    {
      message: "Enter your organization or institute name",
      path: ["organization_name"],
    }
  )
  .refine(
    (data) => data.age >= 18 || (
      Boolean(data.guardian_name?.trim()) &&
      Boolean(data.guardian_relationship?.trim()) &&
      Boolean(data.guardian_email?.trim()) &&
      Boolean(data.guardian_phone?.trim())
    ),
    {
      message: "Enter the parent or lawful guardian’s name, relationship, email, and phone for participants under 18",
      path: ["guardian_name"],
    }
  );

function validateCategoryAge(data, categories = RACE_CATEGORIES) {
  const category = (categories && categories[data.ride_category]) || RACE_CATEGORIES[data.ride_category];
  if (!category) return;
  if (category.min_age !== null && category.min_age !== undefined && data.age < category.min_age) {
    throw new ValidationError(
      `You do not meet the minimum age requirement (${category.min_age} years) for this ride category`
    );
  }
  if (category.max_age !== null && category.max_age !== undefined && data.age > category.max_age) {
    throw new ValidationError(
      `You exceed the maximum age requirement (${category.max_age} years) for this ride category`
    );
  }
}

const paymentVerifySchema = z.object({
  order_id: z.string().trim().min(3).max(100).regex(/^[A-Za-z0-9_-]+$/, "Enter a valid order ID"),
}).strict();

const cashfreePaymentVerifySchema = paymentVerifySchema;

const nullableFollowupText = (schema) => z.preprocess(
  (value) => typeof value === "string" && value.trim() === "" ? null : value,
  schema.optional().nullable()
);

const registrationFollowupSchema = z.object({
  city: z.string().trim().min(2).max(100).optional(),
  gender: z.enum(["Female", "Male", "Non-binary", "Prefer not to say"]).optional(),
  t_shirt_size: z.enum(["XS", "S", "M", "L", "XL", "XXL", "N/A"]).optional(),
  organization_type: z.enum(["School/College", "Corporate", "Cycling Club", "Individual"]).optional(),
  organization_name: z.string().trim().max(200).nullable().optional(),
  media_consent_accepted: z.boolean().optional(),
  address_line1: z.string().trim().min(3, "Enter at least 3 characters for address line 1").max(200),
  address_line2: z.string().trim().max(200).optional().nullable(),
  state: indianStateSchema,
  postal_code: z.string().trim().regex(/^\d{6}$/, "Enter a valid 6-digit PIN code"),
  emergency_contact: z.string().trim().min(8, "Enter a valid emergency contact mobile number").max(32).optional(),
  guardian_name: nullableFollowupText(z.string().trim().min(2, "Enter the guardian’s full name").max(160)),
  guardian_relationship: nullableFollowupText(z.string().trim().min(1, "Enter the guardian’s relationship").max(80)),
  guardian_email: nullableFollowupText(z.string().trim().email().max(255)),
  guardian_phone: nullableFollowupText(z.string().trim().min(8, "Enter a valid guardian mobile number").max(32)),
}).strict().superRefine(safeParticipantText);

const statusUpdateSchema = z.object({
  status: z.enum(REGISTRATION_STATUSES),
});

const guardianConsentUpdateSchema = z.object({
  guardian_name: z.string().trim().min(2).max(160),
  guardian_relationship: z.string().trim().min(2).max(80),
  guardian_email: z.string().trim().email().max(255),
  guardian_phone: z.string().trim().min(8).max(32),
  guardian_consent_accepted: z.literal(true),
});

function normalizeGuardianConsentInput(payload) {
  return {
    ...payload,
    guardian_name: payload.guardian_name.trim(),
    guardian_relationship: payload.guardian_relationship.trim(),
    guardian_email: normalizeEmail(payload.guardian_email),
    guardian_phone: normalizeIndianMobile(payload.guardian_phone),
    guardian_consent_at: new Date().toISOString(),
  };
}

const bulkStatusUpdateSchema = z.object({
  registration_ids: z.array(z.number().int().positive()).min(1).max(1000),
  status: z.enum(REGISTRATION_STATUSES),
});

const bulkBatchSchema = z.object({
  registration_ids: z.array(z.number().int().positive()).min(1).max(5000),
  batch_name: z
    .union([z.string().trim().max(64), z.null(), z.undefined()])
    .transform((val) => (val && typeof val === "string" && val.trim().length > 0 ? val.trim() : null)),
});

const offerSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().max(2000).nullable().optional(),
  code: z.string().max(64).nullable().optional(),
  active: z.boolean().default(true),
  starts_at: z.string().datetime().nullable().optional(),
  ends_at: z.string().datetime().nullable().optional(),
});

const chiefGuestSchema = z.object({
  name: z.string().trim().min(2).max(160),
  designation: z.string().trim().min(2).max(200),
  bio: z.string().max(3000).nullable().optional(),
  image_url: z.string().max(500).nullable().optional(),
  featured: z.boolean().default(true),
  display_order: z.number().int().min(0).default(0),
});

const galleryItemSchema = z.object({
  title: z.string().trim().max(160).optional().default(""),
  caption: z.string().max(2000).nullable().optional().default(""),
  category: z.string().trim().max(80).default("Event"),
  image_url: z.string().max(1000),
  featured: z.boolean().default(true),
  display_order: z.number().int().min(0).default(0),
});

const organizingMemberSchema = z.object({
  name: z.string().trim().min(2).max(160),
  role: z.string().trim().min(2).max(200),
  message: z.string().trim().min(10).max(1000),
  image_url: z.string().max(500).nullable().optional(),
  display_order: z.number().int().min(0).default(0),
  visible: z.boolean().default(true),
});

const sponsorshipTierSchema = z.object({
  name: z.string().trim().min(2).max(120),
  amount_paise: z.number().int().min(0).max(100_000_000),
  availability: z.string().trim().min(2).max(120),
  benefits: z.string().trim().min(10).max(2000),
  complimentary_entries: z.number().int().min(0).max(1000).default(0),
  active: z.boolean().default(true),
  display_order: z.number().int().min(0).default(0),
});

const delegationSchema = z.object({
  organization: z.string().trim().min(2).max(160),
  contact_name: z.string().trim().min(2).max(160),
  contact_email: z.string().max(255).nullable().optional(),
  contact_phone: z.string().max(32).nullable().optional(),
  member_count: z.number().int().min(1).max(10_000).default(1),
  status: z.enum(DELEGATION_STATUSES).default("invited"),
  notes: z.string().max(3000).nullable().optional(),
  image_url: z.string().max(500).nullable().optional(),
});

const adminLoginSchema = z.object({
  username: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{1,119}$/).optional(),
  admin_key: z.string().trim().min(1).max(512),
});

const financeRevenueItemSchema = z.object({ id: z.string().trim().min(1).max(80), name: z.string().trim().min(1).max(240), amount: z.coerce.number().finite().min(0).max(100_000_000), confirmed: z.boolean().default(false), category: z.string().trim().max(80).optional() });
const financeExpenseItemSchema = z.object({ id: z.string().trim().min(1).max(80), label: z.string().trim().min(1).max(300), amount: z.coerce.number().finite().min(0).max(100_000_000), unitCost: z.coerce.number().finite().min(0).max(100_000).optional(), isVariable: z.boolean().optional(), variablePerRider: z.coerce.number().finite().min(0).max(100_000).optional() });
const financeBudgetSchema = z.object({
  sponsorships: z.array(financeRevenueItemSchema).max(100), vendors: z.array(financeRevenueItemSchema).max(100), delegations: z.array(financeRevenueItemSchema).max(100),
  expense_categories: z.array(z.object({ id: z.string().trim().min(1).max(80), title: z.string().trim().min(1).max(160), icon: z.string().trim().max(64).optional(), color: z.string().trim().max(32).optional(), items: z.array(financeExpenseItemSchema).max(200) })).max(50),
  budget_plan: z.object({
    expected_riders: z.union([z.number().int().min(0).max(100_000), z.null()]).optional(),
    average_ticket: z.union([z.number().finite().min(0).max(1_000_000), z.null()]).optional(),
    setup_complete: z.boolean().optional(),
  }).optional(),
  expected_updated_at: z.union([z.string().datetime(), z.null()]),
});

const aiFeedbackSchema = z.object({
  rating: z.enum(["positive", "negative"]),
  reason: z.string().trim().max(100).nullable().optional(),
  comments: z.string().trim().max(1000).nullable().optional(),
  message_id: z.string().trim().max(64).nullable().optional(),
  conversation_id: z.string().trim().max(64).nullable().optional(),
});

const aiConversationCreateSchema = z.object({
  id: z.string().trim().max(64).optional(),
  title: z.string().trim().max(200).optional(),
});

const aiMessageCreateSchema = z.object({
  id: z.string().trim().max(64).optional(),
  role: z.enum(["user", "assistant"]),
  content: z.string().trim().min(1).max(50000),
  status: z.enum(["pending", "streaming", "completed", "cancelled", "failed"]).default("completed"),
  error_message: z.string().trim().max(1000).nullable().optional(),
  rag_citations: z.array(z.any()).optional(),
});

const volunteerSessionSchema = z.object({
  volunteer_pin: z.string().trim().min(4).max(64),
  volunteer_name: z.string().trim().min(2).max(80).default("Volunteer"),
});

const checkinScanSchema = z.object({
  scan_value: z.string().trim().min(8).max(2048),
  source_device: z.string().trim().min(2).max(120).nullable().optional(),
});

const checkinManualSchema = z.object({
  registration_id: z.number().int().positive(),
  source_device: z.string().trim().min(2).max(120).nullable().optional(),
});

const eventUpdateEmailSchema = z.object({
  subject: z.string().trim().max(160).optional().default(""),
  message: z.string().trim().max(5000).optional().default(""),
  filter_category: z.enum(["all", ...Object.keys(RACE_CATEGORIES)]).default("all"),
  purpose: z.enum(["event_update", "registration_details"]).default("event_update"),
}).superRefine((data, context) => {
  if (data.purpose === "event_update" && data.subject.length < 3) {
    context.addIssue({ code: "custom", path: ["subject"], message: "Enter an email subject with at least 3 characters" });
  }
  if (data.purpose === "event_update" && data.message.length < 3) {
    context.addIssue({ code: "custom", path: ["message"], message: "Enter an email message with at least 3 characters" });
  }
});
const visitorEventSchema = z.object({ path: z.string().trim().min(1).max(160), timezone: z.string().trim().max(80).optional(), locale: z.string().trim().max(40).optional() });

const siteSectionsPatchSchema = z
  .object({
    experience: z.boolean().optional(),
    editions: z.boolean().optional(),
    about: z.boolean().optional(),
    members: z.boolean().optional(),
    routes: z.boolean().optional(),
    updates: z.boolean().optional(),
    gallery: z.boolean().optional(),
    why_sport: z.boolean().optional(),
    faq: z.boolean().optional(),
    contact: z.boolean().optional(),
    sponsors: z.boolean().optional(),
    community: z.boolean().optional(),
    partners: z.boolean().optional(),
    vendors: z.boolean().optional(),
  })
  .partial();

const raceCategorySettingSchema = z
  .object({
    capacity: z.number().int().min(1).max(100000).optional(),
    min_age: z.union([z.number().int().min(1).max(100), z.null()]).optional(),
    max_age: z.union([z.number().int().min(1).max(100), z.null()]).optional(),
    early_bird: z.number().int().min(0).max(10000000).optional(),
    regular: z.number().int().min(0).max(10000000).optional(),
    last_week: z.number().int().min(0).max(10000000).optional(),
  })
  .partial();

const registrationOperationsSchema = z.object({
  event_capacity: z.number().int().min(1).max(100_000).optional(),
  early_bird_limit: z.number().int().min(0).max(100_000).optional(),
  early_bird_enabled: z.boolean().optional(),
  race_categories: z.record(z.string().refine(name => Object.hasOwn(RACE_CATEGORIES, name), "Select a valid race category"), raceCategorySettingSchema).optional(),
}).refine((value) => Object.keys(value).length > 0, { message: "Provide at least one registration setting to update" });

const siteSettingsPatchSchema = z
  .object({
    expected_updated_at: z.string().datetime().nullable().optional(),
    event_date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value && !value.startsWith("0000"), "Enter a valid event date").optional(),
    event_start_time: z.string().trim().min(3).max(20).optional(),
    event_location: z.string().trim().min(2).max(160).optional(),
    edition_label: z.string().trim().min(2).max(60).optional(),
    registration_open: z.boolean().optional(),
    partner_applications_open: z.boolean().optional(),
    vendor_applications_open: z.boolean().optional(),
    early_bird_limit: z.number().int().min(0).max(100000).optional(),
    early_bird_enabled: z.boolean().optional(),
    race_categories: z.record(z.string().refine(name => Object.hasOwn(RACE_CATEGORIES, name), "Select a valid race category"), raceCategorySettingSchema).optional(),
    hero_images: z.array(z.string().max(1000).refine((v) => isLocalOrInternalMediaPath(v) || v.startsWith("https://"))).max(5).optional(),
    feature_section: z.object({
      enabled: z.boolean().optional(),
      eyebrow: z.string().trim().max(80).optional(),
      title: z.string().trim().max(160).optional(),
      body: z.string().trim().max(1000).optional(),
      image_url: z.union([
        z.literal(""),
        z.string().max(1000).refine((v) => isLocalOrInternalMediaPath(v) || v.startsWith("https://"))
      ]).optional(),
    }).optional(),
    prize_pool: z.object({
      enabled: z.boolean().optional(),
      eyebrow: z.string().trim().max(80).optional(),
      title: z.string().trim().max(160).optional(),
      body: z.string().trim().max(1000).optional(),
      total: z.string().trim().max(80).optional(),
      prizes: z.array(z.object({ label: z.string().trim().min(1).max(120), amount: z.string().trim().min(1).max(80), detail: z.string().trim().max(240).optional() })).max(20).optional(),
      terms: z.string().trim().max(1000).optional(),
    }).optional(),
    participant_kit: z.object({
      enabled: z.boolean().optional(),
      eyebrow: z.string().trim().max(80).optional(),
      title: z.string().trim().max(160).optional(),
      body: z.string().trim().max(1000).optional(),
      items: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
      note: z.string().trim().max(500).optional(),
    }).optional(),
    sections: siteSectionsPatchSchema.optional(),
    social_links: z.object({
      instagram: z.string().trim().max(300).refine(value => !value || /^https:\/\//i.test(value) && (() => { try { return Boolean(new URL(value).hostname); } catch { return false; } })(), "Use a valid HTTPS link or leave blank").optional(),
      youtube: z.string().trim().max(300).refine(value => !value || /^https:\/\//i.test(value) && (() => { try { return Boolean(new URL(value).hostname); } catch { return false; } })(), "Use a valid HTTPS link or leave blank").optional(),
      facebook: z.string().trim().max(300).refine(value => !value || /^https:\/\//i.test(value) && (() => { try { return Boolean(new URL(value).hostname); } catch { return false; } })(), "Use a valid HTTPS link or leave blank").optional(),
      linkedin: z.string().trim().max(300).refine(value => !value || /^https:\/\//i.test(value) && (() => { try { return Boolean(new URL(value).hostname); } catch { return false; } })(), "Use a valid HTTPS link or leave blank").optional(),
    }).optional(),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, {
    message: "Provide at least one field to update",
  });

const communityPostSchema = z.object({
  name: z.string().trim().min(2).max(80),
  message: z.string().trim().min(4).max(500),
  consent_accepted: z.union([z.boolean(), z.string(), z.number()]).transform((v) => {
    if (typeof v === "boolean") return v;
    const str = String(v).trim().toLowerCase();
    return str === "true" || str === "1" || str === "on" || str === "yes";
  }),
  image_url: z.union([
    z.string().max(1000).refine((v) => !v || isLocalOrInternalMediaPath(v) || v.startsWith("https://") || v.startsWith("http://localhost") || v.startsWith("http://127.0.0.1")),
    z.literal(""),
    z.null()
  ]).optional(),
});

const communityModerationSchema = z.object({
  status: z.enum(["approved", "rejected"]),
  reason: z.string().trim().max(500).optional(),
});

const volunteerAccountCreateSchema = z.object({
  volunteer_id: z.string().trim().min(2).max(80).regex(/^[a-zA-Z0-9._-]+$/).optional().or(z.literal("")),
  display_name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().optional().or(z.literal("")),
  phone: z.string().trim().max(40).optional().or(z.literal("")),
  role: z.string().trim().max(100).optional().or(z.literal("")),
  organization: z.string().trim().max(150).optional().or(z.literal("")),
  password: z.string().min(6).max(128).optional().or(z.literal("")),
  send_email: z.boolean().optional(),
});

const volunteerAccountUpdateSchema = z
  .object({
    display_name: z.string().trim().min(2).max(120).optional(),
    email: z.string().trim().email().optional().or(z.literal("")),
    phone: z.string().trim().max(40).optional().or(z.literal("")),
    role: z.string().trim().max(100).optional().or(z.literal("")),
    organization: z.string().trim().max(150).optional().or(z.literal("")),
    password: z.string().min(6).max(128).optional(),
    active: z.boolean().optional(),
    certificate_status: z.string().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Provide at least one volunteer change",
  });

function normalizeProductInput(payload) {
  return {
    ...payload,
    image_url: validateHttpsUrl(payload.image_url),
    description: payload.description ?? null,
  };
}

function normalizeProductUpdateInput(payload) {
  const data = { ...payload };
  if (Object.prototype.hasOwnProperty.call(data, "image_url")) {
    data.image_url = validateHttpsUrl(data.image_url);
  }
  if (!Object.prototype.hasOwnProperty.call(data, "description")) {
    delete data.description;
  }
  return data;
}

function normalizeOrderInput(payload) {
  const normalized = {
    ...payload,
    email: normalizeEmail(payload.email),
    phone: payload.phone ? normalizeIndianMobile(payload.phone) : null,
  };
  const productIds = normalized.items.map((line) => line.product_id);
  if (new Set(productIds).size !== productIds.length) {
    throw new ValidationError("Each product may appear only once in an order");
  }
  return normalized;
}

function normalizeRegistrationInput(payload) {
  const normalizedPhone = normalizeIndianMobile(payload.phone);
  const usePrimary = payload.whatsapp_use_primary !== false;
  let normalizedWhatsappNumber = null;
  if (!usePrimary && payload.whatsapp_number && String(payload.whatsapp_number).trim()) {
    try {
      normalizedWhatsappNumber = normalizeIndianMobile(payload.whatsapp_number);
    } catch {
      throw new ValidationError("Enter a valid WhatsApp phone number");
    }
  }
  const optIn = payload.whatsapp_opt_in === true;
  const isMinor = Number(payload.age) < 18;
  let guardianPhone = null;
  if (isMinor) {
    try {
      guardianPhone = normalizeIndianMobile(payload.guardian_phone);
    } catch {
      throw new ValidationError("Enter a valid parent or guardian mobile number");
    }
  }

  const preferredWhatsappNumber = optIn
    ? (usePrimary ? normalizedPhone : normalizedWhatsappNumber)
    : null;

  return {
    ...payload,
    email: normalizeEmail(payload.email),
    phone: normalizedPhone,
    // Older administrative views expect this column to be populated. When a
    // rider does not provide a separate emergency contact, use their verified
    // registration phone as the operational fallback.
    emergency_contact: normalizeIndianMobile(payload.emergency_contact || payload.phone),
    organization_type: payload.organization_type || "Individual",
    organization_name: payload.organization_name ? payload.organization_name.trim() : null,
    whatsapp_use_primary: usePrimary,
    whatsapp_number: optIn ? normalizedWhatsappNumber : null,
    preferred_whatsapp_number: preferredWhatsappNumber,
    whatsapp_opt_in: optIn,
    whatsapp_consent_at: optIn ? (payload.whatsapp_consent_at || new Date().toISOString()) : null,
    guardian_name: isMinor ? payload.guardian_name.trim() : null,
    guardian_relationship: isMinor ? payload.guardian_relationship.trim() : null,
    guardian_email: isMinor ? normalizeEmail(payload.guardian_email) : null,
    guardian_phone: guardianPhone,
    guardian_consent_accepted: isMinor && payload.guardian_consent_accepted === true,
    guardian_consent_at: isMinor && payload.guardian_consent_accepted === true ? new Date().toISOString() : null,
    media_consent_accepted: payload.media_consent_accepted === true,
    media_consent_at: payload.media_consent_accepted === true ? new Date().toISOString() : null,
    waiver_accepted_at: payload.waiver_accepted ? new Date().toISOString() : null,
    privacy_accepted_at: payload.privacy_accepted ? new Date().toISOString() : null,
    expected_fee_paise: payload.expected_fee_paise !== undefined && payload.expected_fee_paise !== null ? Number(payload.expected_fee_paise) : null,
  };
}

function normalizeOfferInput(payload) {
  return {
    ...payload,
    description: payload.description ?? null,
    code: payload.code ?? null,
    starts_at: payload.starts_at ?? null,
    ends_at: payload.ends_at ?? null,
  };
}

function normalizeChiefGuestInput(payload) {
  return {
    ...payload,
    bio: payload.bio ?? null,
    image_url: validateProfileImageUrl(payload.image_url),
  };
}

function normalizeGalleryItemInput(payload) {
  return {
    ...payload,
    title: payload.title?.trim() || "",
    caption: payload.caption?.trim() || "",
    category: payload.category?.trim() || "Event",
    image_url: validateProfileImageUrl(payload.image_url),
    featured: payload.featured !== false,
    display_order: Number.isInteger(payload.display_order) ? payload.display_order : 0,
  };
}

function normalizeOrganizingMemberInput(payload) {
  return {
    ...payload,
    image_url: validateProfileImageUrl(payload.image_url),
  };
}

function normalizeDelegationInput(payload) {
  return {
    ...payload,
    contact_email: payload.contact_email ? normalizeEmail(payload.contact_email) : null,
    contact_phone: payload.contact_phone ? normalizeIndianMobile(payload.contact_phone) : null,
    notes: payload.notes ?? null,
  };
}

function parseSchema(schema, payload) {
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new ValidationError(issue?.message || "Invalid request payload");
  }
  return parsed.data;
}

const VENDOR_CATEGORIES = [
  'Cycling & Sports',
  'Food & Nutrition',
  'Hydration',
  'Healthcare',
  'Apparel',
  'Photography',
  'Media',
  'Equipment',
  'Logistics',
  'Printing',
  'Merchandise',
  'Technology',
  'Other',
];

const PARTNER_STATUSES = [
  'SUBMITTED',
  'UNDER_REVIEW',
  'SHORTLISTED',
  'NEGOTIATION',
  'APPROVED',
  'PAYMENT_PENDING',
  'PAYMENT_VERIFIED',
  'ASSETS_PENDING',
  'ASSETS_APPROVED',
  'EVENT_READY',
  'COMPLETED',
  'REJECTED',
];

const VENDOR_STATUSES = [
  'SUBMITTED',
  'UNDER_REVIEW',
  'APPROVED',
  'REJECTED',
  'EVENT_READY',
  'COMPLETED',
];

const partnerApplicationSchema = z.object({
  company_name: z.string().trim().min(2).max(200),
  business_type: z.string().trim().min(2).max(100).optional().default('Corporate'),
  contact_name: z.string().trim().min(2).max(160),
  designation: z.string().trim().max(120).optional().default(''),
  email: z.string().trim().email().max(255),
  phone: z.string().trim().regex(/^(?:\+91[ -]?)?[6-9]\d{9}$/),
  website: z.union([z.string().url().refine((value) => /^https?:\/\//i.test(value), 'Website must use HTTP or HTTPS'), z.literal('')]).nullable().optional(),
  gst_number: z.string().trim().max(32).nullable().optional(),
  pan_number: z.string().trim().max(32).nullable().optional(),
  address: z.string().trim().max(500).optional().default(''),
  city: z.string().trim().max(100).optional().default(''),
  state: z.string().trim().max(100).optional().default(''),
  pincode: z.string().trim().max(20).optional().default(''),
  sponsorship_tier_id: z.coerce.number().int().positive().nullable().optional(),
  selected_package: z.string().trim().max(120).optional().default(''),
  partnership_type: z.string().trim().max(100).optional().default('Cash Sponsorship'),
  proposed_value: z.string().trim().max(100).nullable().optional(),
  custom_description: z.string().trim().max(3000).nullable().optional(),
  brand_name: z.string().trim().max(200).nullable().optional(),
  brand_tagline: z.string().trim().max(255).nullable().optional(),
  brand_description: z.string().trim().max(3000).nullable().optional(),
  industry: z.string().trim().max(120).nullable().optional(),
  social_links: z.union([z.record(z.string()), z.string()]).optional().default({}),
  activation_options: z.union([z.array(z.string()), z.string()]).optional().default([]),
  activation_description: z.string().trim().max(3000).nullable().optional(),
  visibility_interests: z.union([z.array(z.string()), z.string()]).optional().default([]),
  accurate_info_consent: z.union([z.boolean(), z.string(), z.number()]).optional().default(true),
  contact_consent: z.union([z.boolean(), z.string(), z.number()]).optional().default(true),
  message: z.string().trim().max(3000).nullable().optional(),
  logo_url: z.union([z.string().url().max(1000), z.literal(""), z.null()]).optional(),
});

const vendorApplicationSchema = z.object({
  business_name: z.string().trim().min(2).max(200),
  representative_name: z.string().trim().min(2).max(160),
  contact_name: z.string().trim().max(160).optional(),
  email: z.string().trim().email().max(255),
  phone: z.string().trim().regex(/^(?:\+91[ -]?)?[6-9]\d{9}$/),
  category: z.enum(VENDOR_CATEGORIES),
  gst_number: z.string().trim().max(32).nullable().optional(),
  pan_number: z.string().trim().max(32).nullable().optional(),
  address: z.string().trim().min(2).max(500),
  city: z.string().trim().max(100).optional().default(''),
  state: z.string().trim().max(100).optional().default(''),
  pincode: z.string().trim().max(20).optional().default(''),
  products_services: z.string().trim().min(5).max(3000),
  description: z.string().trim().min(10).max(3000),
  space_requirement: z.string().trim().max(120).nullable().optional(),
  electricity_required: z.union([z.boolean(), z.string()]).optional().default(false).transform(v => v === true || v === 'true' || v === '1'),
  water_required: z.union([z.boolean(), z.string()]).optional().default(false).transform(v => v === true || v === 'true' || v === '1'),
  furniture_required: z.union([z.boolean(), z.string()]).optional().default(false).transform(v => v === true || v === 'true' || v === '1'),
  branding_support_required: z.union([z.boolean(), z.string()]).optional().default(false).transform(v => v === true || v === 'true' || v === '1'),
  vehicle_access_required: z.union([z.boolean(), z.string()]).optional().default(false).transform(v => v === true || v === 'true' || v === '1'),
  staff_count: z.coerce.number().int().min(1).max(100).optional().default(1),
  accurate_info_consent: z.union([z.boolean(), z.string(), z.number()]).optional().default(true),
});

const partnerVendorReviewSchema = z.object({
  status: z.string().trim().min(2).max(64),
  notes: z.string().trim().max(2000).optional(),
});

function normalizePartnerApplicationInput(payload) {
  let parsedSocial = payload.social_links;
  if (typeof parsedSocial === 'string') {
    try { parsedSocial = JSON.parse(parsedSocial); } catch { parsedSocial = {}; }
  }
  let parsedActivation = payload.activation_options;
  if (typeof parsedActivation === 'string') {
    try { parsedActivation = JSON.parse(parsedActivation); } catch { parsedActivation = [parsedActivation].filter(Boolean); }
  }
  let parsedVisibility = payload.visibility_interests;
  if (typeof parsedVisibility === 'string') {
    try { parsedVisibility = JSON.parse(parsedVisibility); } catch { parsedVisibility = [parsedVisibility].filter(Boolean); }
  }

  return {
    ...payload,
    email: normalizeEmail(payload.email),
    phone: normalizeIndianMobile(payload.phone),
    website: payload.website || null,
    sponsorship_tier_id: payload.sponsorship_tier_id || null,
    social_links: parsedSocial || {},
    activation_options: parsedActivation || [],
    visibility_interests: parsedVisibility || [],
    gst_number: payload.gst_number || null,
    pan_number: payload.pan_number || null,
    brand_name: payload.brand_name || payload.company_name,
    brand_tagline: payload.brand_tagline || null,
    brand_description: payload.brand_description || null,
    industry: payload.industry || null,
    custom_description: payload.custom_description || payload.message || null,
    proposed_value: payload.proposed_value || null,
  };
}

function normalizeVendorApplicationInput(payload) {
  return {
    ...payload,
    representative_name: payload.representative_name || payload.contact_name || '',
    contact_name: payload.contact_name || payload.representative_name || '',
    email: normalizeEmail(payload.email),
    phone: normalizeIndianMobile(payload.phone),
    gst_number: payload.gst_number || null,
    pan_number: payload.pan_number || null,
    space_requirement: payload.space_requirement || null,
  };
}

module.exports = {
  normalizeIndianMobile,
  normalizeEmail,
  parseSchema,
  productCreateSchema,
  productUpdateSchema,
  orderCreateSchema,
  registrationCreateSchema,
  paymentVerifySchema,
  cashfreePaymentVerifySchema,
  registrationFollowupSchema,
  statusUpdateSchema,
  guardianConsentUpdateSchema,
  normalizeGuardianConsentInput,
  bulkStatusUpdateSchema,
  bulkBatchSchema,
  offerSchema,
  chiefGuestSchema,
  galleryItemSchema,
  organizingMemberSchema,
  sponsorshipTierSchema,
  delegationSchema,
  adminLoginSchema,
  financeBudgetSchema,
  registrationOperationsSchema,
  aiFeedbackSchema,
  aiConversationCreateSchema,
  aiMessageCreateSchema,
  volunteerSessionSchema,
  checkinScanSchema,
  checkinManualSchema,
  eventUpdateEmailSchema,
  visitorEventSchema,
  siteSettingsPatchSchema,
  communityPostSchema,
  communityModerationSchema,
  volunteerAccountCreateSchema,
  volunteerAccountUpdateSchema,
  partnerApplicationSchema,
  vendorApplicationSchema,
  partnerVendorReviewSchema,
  normalizeProductInput,
  normalizeProductUpdateInput,
  normalizeOrderInput,
  normalizeRegistrationInput,
  normalizeOfferInput,
  normalizeChiefGuestInput,
  normalizeGalleryItemInput,
  normalizeOrganizingMemberInput,
  normalizeDelegationInput,
  normalizePartnerApplicationInput,
  normalizeVendorApplicationInput,
  validateHttpsUrl,
  validateProfileImageUrl,
  validateCategoryAge,
  VENDOR_CATEGORIES,
  PARTNER_STATUSES,
  VENDOR_STATUSES,
};
