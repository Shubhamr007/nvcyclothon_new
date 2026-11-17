const request = require("supertest");
const { buildApplication } = require("../src/bootstrap");
const { currentRegistrationPrice } = require("../src/services/registrationOperations");

describe("Finance registration pricing and capacity controls", () => {
  let runtime;
  let adminToken;

  beforeAll(async () => {
    runtime = await buildApplication({
      env: {
        NODE_ENV: "test",
        ENVIRONMENT: "test",
        DB_BACKEND: "mock",
        ADMIN_AUTH_ENABLED: "true",
        ADMIN_API_KEY: "registration-operations-test-key",
        ALLOWED_HOSTS: "127.0.0.1,localhost",
        CASHFREE_ENABLED: "false",
        EMAIL_ENABLED: "false",
      },
      logger: { info() {}, error() {}, log() {} },
    });
    const login = await request(runtime.app)
      .post("/api/admin/session")
      .send({ admin_key: "registration-operations-test-key" });
    adminToken = login.body.access_token;
  });

  afterAll(async () => runtime.close());

  beforeEach(async () => {
    runtime.repository.reset();
    runtime.resetRateLimits();
    await runtime.repository.ensureAdminUser(runtime.config.adminUsername, runtime.config.adminBootstrapPassword);
    const login = await request(runtime.app).post('/api/admin/session').send({ admin_key: 'registration-operations-test-key' }).expect(200);
    adminToken = login.body.access_token;
  });

  it("calculates the existing Early Bird, standard, and last-week price rules", () => {
    const category = { early_bird: 39900, regular: 49900, last_week: 59900 };
    expect(currentRegistrationPrice({
      now: new Date("2026-10-31T00:00:00.000Z"), eventDate: "2026-11-22",
      categoryName: "10 Km Green Ride", category, earlyBirdEnabled: true,
      earlyBirdLimit: 50, occupiedCount: 49,
    })).toEqual({ amount_paise: 39900, price_type: "early_bird" });
    expect(currentRegistrationPrice({
      now: new Date("2026-10-31T00:00:00.000Z"), eventDate: "2026-11-22",
      categoryName: "10 Km Green Ride", category, earlyBirdEnabled: true,
      earlyBirdLimit: 50, occupiedCount: 50,
    })).toEqual({ amount_paise: 49900, price_type: "standard" });
    expect(currentRegistrationPrice({
      now: new Date("2026-11-15T00:00:00.000Z"), eventDate: "2026-11-22",
      categoryName: "10 Km Green Ride", category, earlyBirdEnabled: true,
      earlyBirdLimit: 50, occupiedCount: 0,
    })).toEqual({ amount_paise: 59900, price_type: "last_week" });
  });

  it("serves public availability and protects operational settings behind admin auth", async () => {
    const publicResponse = await request(runtime.app).get("/api/content/registration-availability");
    expect(publicResponse.statusCode).toBe(200);
    expect(publicResponse.body.event_capacity).toBe(500);
    expect(publicResponse.body.categories["10 Km Green Ride"].current_fee_paise).toBeTruthy();

    const unauthorized = await request(runtime.app).get("/api/admin/finance/registration-operations");
    expect(unauthorized.statusCode).toBe(401);

    await request(runtime.app)
      .patch("/api/admin/settings")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ event_date: "2099-11-22" })
      .expect(200);
    const saved = await request(runtime.app)
      .put("/api/admin/finance/registration-operations")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ early_bird_enabled: false, early_bird_limit: 50 })
      .expect(200);
    expect(saved.body.settings.early_bird_enabled).toBe(false);
    const updatedPublic = await request(runtime.app).get("/api/content/registration-availability");
    expect(updatedPublic.body.categories["10 Km Green Ride"].current_fee_paise).toBe(49900);
    expect(updatedPublic.body.categories["10 Km Green Ride"].price_type).toBe("standard");
  });

  it("enforces total and category capacity and rejects lowering capacity below occupied places", async () => {
    const categories = Object.fromEntries([
      "60 Km Road Challenge", "30 Km MTB Challenge", "10 Km Green Ride", "Kid-o-thon",
    ].map((name) => [name, { capacity: 2 }]));
    await request(runtime.app)
      .put("/api/admin/finance/registration-operations")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ event_capacity: 2, race_categories: categories })
      .expect(200);

    const createRider = (email) => request(runtime.app)
      .post("/api/cyclothon/registrations")
      .send({
        address_line1: "12 Rider Lane", state: "Madhya Pradesh", postal_code: "486001", full_name: "Capacity Test Rider",
        email,
        phone: "+919876543210",
        age: 25,
        city: "Rewa",
        gender: "Prefer not to say",
        ride_category: "10 Km Green Ride",
        t_shirt_size: "M",
        waiver_accepted: true,
        privacy_accepted: true,
      });

    await createRider("capacity-one@example.com").expect(201);
    await createRider("capacity-two@example.com").expect(201);
    await createRider("capacity-three@example.com").expect(409);

    const reducedEvent = await request(runtime.app)
      .put("/api/admin/finance/registration-operations")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ event_capacity: 1, race_categories: Object.fromEntries(Object.keys(categories).map((name) => [name, { capacity: 1 }])) });
    expect(reducedEvent.statusCode).toBe(409);

    const reducedCategory = await request(runtime.app)
      .put("/api/admin/finance/registration-operations")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ race_categories: { "10 Km Green Ride": { capacity: 1 } } });
    expect(reducedCategory.statusCode).toBe(409);
  });
});
