const { buildAdminContext, planAdminQuery } = require('../src/services/adminAiData');
const { runAdminCoPilot, getAdminCoPilotSystemPrompt } = require('../src/services/coPilot');
const { VectorDatabase } = require('../src/services/vectorStore');
const { isApprovedChunk, KNOWLEDGE_CHUNKS } = require('../src/services/ragKnowledge');
const { callOllamaChat } = require('../src/services/ollama');
const { MockRepository } = require('../src/db/mockRepository');

const config = { environment: 'test', ollamaEnabled: true, ollamaModel: 'test', ollamaUrl: 'http://model.test' };
const approved = { status: 'approved', owner: 'Race director', source: 'Approved safety plan v1', approvedAt: '2026-01-01', effectiveFrom: '2026-01-01' };
const streamResponse = (events) => {
  const text = events.map((e) => JSON.stringify(e)).join('\n') + '\n';
  const bytes = new TextEncoder().encode(text);
  // Split JSON frames and multibyte characters across network chunks.
  return { ok: true, body: new ReadableStream({ start(c) {
    for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7));
    c.close();
  } }) };
};

afterEach(() => vi.restoreAllMocks());

describe('Admin assistant data accuracy and latency architecture', () => {
  it.each([
    ['Are helmets required?', []],
    ['Show unpaid participants in 60 km page 2', ['analytics', 'participants']],
    ['What is our budget surplus?', ['finance']],
    ['Show volunteer roster', ['volunteers']],
    ['Give an event readiness overview', ['analytics']],
  ])('selects only relevant operations: %s', (query, domains) => {
    expect(planAdminQuery(query).domains.sort()).toEqual(domains.sort());
  });

  it('uses the most recent explicit filters in follow-up queries', () => {
    const plan = planAdminQuery('Show unpaid riders in 60km page 2\nWhat about paid riders in 30km page 3');
    expect(plan.filters).toMatchObject({ payment: 'paid', route: '30 Km MTB Challenge', offset: 40 });
    expect(planAdminQuery('Show participants city is Rewa page 2').filters).toMatchObject({ search: 'Rewa', searchField: 'city', offset: 20 });
  });

  it('distinguishes unavailable data from an actual zero and skips unrelated reads', async () => {
    const repository = {
      getSiteSettings: vi.fn().mockResolvedValue({ event_date: '2026-11-22' }),
      getAnalytics: vi.fn().mockRejectedValue(new Error('DB offline')),
      getFinanceSummary: vi.fn(), listVolunteerAccounts: vi.fn(),
    };
    const result = await buildAdminContext(repository, 'How many registered participants?');
    expect(result.sources.analytics).toMatchObject({ status: 'unavailable' });
    expect(result.sources.analytics.data).toBeUndefined();
    expect(repository.getFinanceSummary).not.toHaveBeenCalled();
    expect(repository.listVolunteerAccounts).not.toHaveBeenCalled();
    expect(getAdminCoPilotSystemPrompt(result)).toContain('unavailable');
  });

  it('does not send credentials or unrelated personal data to the model', async () => {
    const result = await buildAdminContext({
      getSiteSettings: async () => ({}),
      listVolunteerAccounts: async () => [{ display_name: 'Volunteer', role: 'checkin', password_hash: 'SECRET', pin: '123456' }],
    }, 'Show volunteer accounts');
    expect(JSON.stringify(result)).not.toContain('SECRET');
    expect(JSON.stringify(result)).not.toContain('123456');
  });

  it('filters the full participant population before pagination, preserving totals on empty pages', async () => {
    const repo = Object.create(MockRepository.prototype);
    repo.tables = { cyclothon_registrations: Array.from({ length: 65 }, (_, index) => ({
      id: index + 1, full_name: `Rider ${index}`, ride_category: '60 Km Road Challenge',
      status: 'approved', payment_status: index < 45 ? 'pending' : 'paid', created_at: '2026-01-01',
    })) };
    const filters = planAdminQuery('Show unpaid participants in 60km page 2').filters;
    const result = await repo.getAiParticipantPage(filters);
    expect(result.total).toBe(45);
    expect(result.items).toHaveLength(20);
    expect(result.truncated).toBe(true);
    expect(result.items.every((r) => r.payment_status === 'pending')).toBe(true);
    expect(await repo.getAiParticipantPage({ ...filters, offset: 100 })).toMatchObject({ total: 45, items: [] });
  });

  it('answers exact count questions from database without calling the model', async () => {
    const fetchSpy = vi.spyOn(global, 'fetch');
    const tokens = [];
    const result = await runAdminCoPilot(config, {
      repository: { getAnalytics: async () => ({ total_registrations: 42 }), getSiteSettings: async () => ({}) },
      messages: [{ role: 'user', content: 'How many registered participants?' }], onToken: (t) => tokens.push(t),
    });
    expect(result.model).toBe('database');
    expect(result.message.content).toContain('42 registered participants');
    expect(tokens.join('')).toBe(result.message.content);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.timings.databaseMs).toBeGreaterThanOrEqual(0);
  });
});

describe('Approved knowledge and compatible retrieval', () => {
  it('excludes legacy unreviewed knowledge from operational answers', async () => {
    const db = new VectorDatabase();
    expect(await db.search('emergency ambulance phone', config)).toEqual([]);
    const drafts = await db.search('emergency ambulance phone', config, { includeDrafts: true });
    expect(drafts.length).toBeGreaterThan(0);
    expect(drafts[0].governance.status).toBe('needs_review');
  });

  it('requires provenance and current validity before approving a source', () => {
    expect(isApprovedChunk({ governance: approved }, Date.parse('2026-11-14'))).toBe(true);
    expect(isApprovedChunk({ governance: { ...approved, owner: null } })).toBe(false);
    expect(isApprovedChunk({ governance: { ...approved, effectiveUntil: '2026-01-02' } })).toBe(false);
    expect(isApprovedChunk({ governance: { ...approved, approvedAt: '2099-01-01' } })).toBe(false);
  });

  it('uses lexical fallback when query and indexed embeddings are incompatible', async () => {
    const db = new VectorDatabase();
    await db.init(config);
    db.indexedChunks = [{ ...KNOWLEDGE_CHUNKS[0], governance: approved, vector: [1, 0], engine: 'ollama', model: 'old-model' }];
    const results = await db.search('helmet', config);
    expect(results[0]).toMatchObject({ retrievalMethod: 'lexical', id: 'kb-rules-safety' });
  });

  it('shares initialization across concurrent requests', async () => {
    const db = new VectorDatabase();
    const spy = vi.spyOn(db, 'buildIndex');
    await Promise.all([db.init(config), db.init(config), db.init(config)]);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('Progressive model responses', () => {
  it('handles split UTF-8 frames and exposes model timings', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(streamResponse([
      { message: { content: 'Revenue ₹' } }, { message: { content: '100' } },
      { done: true, total_duration: 10000000, load_duration: 2000000, eval_count: 4 },
    ]));
    const tokens = [];
    const result = await callOllamaChat(config, { messages: [], onToken: (t) => tokens.push(t) });
    expect(tokens).toEqual(['Revenue ₹', '100']);
    expect(result.content).toBe('Revenue ₹100');
    expect(result.timings.loadMs).toBe(2);
    expect(JSON.parse(global.fetch.mock.calls[0][1].body).stream).toBe(true);
  });

  it('rejects a truncated stream instead of declaring it complete', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(streamResponse([{ message: { content: 'Partial' } }]));
    await expect(callOllamaChat(config, { messages: [], onToken() {} })).rejects.toMatchObject({ code: 'AI_STREAM_INTERRUPTED' });
  });
});

describe('Admin UI stream transport', () => {
  let api;
  beforeAll(async () => { api = await import('../../client/src/api/http.js'); });
  beforeEach(() => { vi.stubGlobal('window', { setTimeout, clearTimeout }); });
  afterEach(() => vi.unstubAllGlobals());

  it('decodes streamed events, preserves authentication and requires completion', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue({
      ...streamResponse([{ type: 'token', content: '₹100' }, { type: 'done', message: { content: '₹100' } }]),
      headers: new Headers({ 'content-type': 'application/x-ndjson' }),
    });
    const events = [];
    const result = await api.streamAdminAiCoPilot('admin-token', { messages: [] }, { onEvent: (e) => events.push(e) });
    expect(result.message.content).toBe('₹100');
    expect(events[0].content).toBe('₹100');
    expect(global.fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer admin-token');
  });

  it('surfaces server errors instead of accepting a partial answer', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue({
      ...streamResponse([{ type: 'token', content: 'Partial' }, { type: 'error', detail: 'Interrupted', code: 'AI_STREAM_ERROR' }]),
      headers: new Headers({ 'content-type': 'application/x-ndjson' }),
    });
    await expect(api.streamAdminAiCoPilot('token', {})).rejects.toMatchObject({ code: 'AI_STREAM_ERROR' });
  });
});
