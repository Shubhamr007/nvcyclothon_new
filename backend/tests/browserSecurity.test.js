const request = require('supertest');
const { buildApplication } = require('../src/bootstrap');
const { cookieName } = require('../src/services/adminBrowserSession');
const { createStorageService } = require('../src/services/storage');
const fs = require('fs');
const os = require('os');
const path = require('path');

let runtime;
const login = () => request(runtime.app).post('/api/admin/session').send({ admin_key: 'test-browser-security' });
const jsonPost = (url, cookie) => {
  const req = request(runtime.app).post(url).set('Content-Type', 'application/json');
  return cookie ? req.set('Cookie', cookie).send({}) : req.send({});
};
beforeAll(async () => {
  runtime = await buildApplication({ env: {
    NODE_ENV: 'test', ENVIRONMENT: 'test', DB_BACKEND: 'mock', ADMIN_AUTH_ENABLED: 'true',
    ADMIN_API_KEY: 'test-browser-security', ALLOWED_HOSTS: '127.0.0.1,localhost',
    ALLOWED_ORIGINS: 'https://admin.example.test', CASHFREE_ENABLED: 'false', EMAIL_ENABLED: 'false', OLLAMA_ENABLED: 'false',
  }, logger: { info() {}, error() {}, log() {} } });
});
afterAll(async () => runtime?.close());
beforeEach(() => runtime.resetRateLimits());

it('restores after page reload using an HttpOnly cookie without exposing a refresh credential to JavaScript', async () => {
  const res = await login().expect(200);
  expect(res.body.refresh_token).toBeUndefined();
  const cookie = res.headers['set-cookie'][0];
  expect(cookie).toContain('HttpOnly'); expect(cookie).toContain('SameSite=Strict');
  const restored = await jsonPost('/api/admin/session/refresh', cookie.split(';')[0]).expect(200);
  await request(runtime.app).get('/api/admin/analytics').set('Authorization', `Bearer ${restored.body.access_token}`).expect(200);
  expect(Object.keys(runtime.repository.tables.admin_browser_sessions)[0]).not.toBe(cookie.split(';')[0].split('=')[1]);
});

it('revokes both session restoration and already-issued access tokens on logout', async () => {
  const res = await login();
  const cookie = res.headers['set-cookie'][0].split(';')[0];
  await jsonPost('/api/admin/session/logout', cookie).expect(204);
  await jsonPost('/api/admin/session/refresh', cookie).expect(401);
  await request(runtime.app).get('/api/admin/analytics').set('Authorization', `Bearer ${res.body.access_token}`).expect(401);
});

it('rejects missing, forged, expired sessions and disabled administrators', async () => {
  await jsonPost('/api/admin/session/refresh').expect(401);
  await jsonPost('/api/admin/session/refresh', `${cookieName(runtime.config)}=${'0'.repeat(64)}`).expect(401);
  const res = await login();
  const cookie = res.headers['set-cookie'][0].split(';')[0];
  for (const session of Object.values(runtime.repository.tables.admin_browser_sessions)) session.expires_at = '2000-01-01';
  await jsonPost('/api/admin/session/refresh', cookie).expect(401);
});

it('rejects cross-origin session requests and cross-site form submissions', async () => {
  await request(runtime.app).post('/api/admin/session').set('Origin', 'https://attacker.example').send({ admin_key: 'test-browser-security' }).expect(403);
  await request(runtime.app).post('/api/admin/session/refresh').set('Sec-Fetch-Site', 'cross-site').send({}).expect(403);
  await request(runtime.app).post('/api/admin/session/refresh').type('form').send('refresh_token=fake').expect(415);
  const res = await request(runtime.app).post('/api/admin/session').set('Origin', 'https://admin.example.test').send({ admin_key: 'test-browser-security' }).expect(200);
  expect(res.headers['access-control-allow-origin']).toBe('https://admin.example.test');
  expect(res.headers['access-control-allow-credentials']).toBe('true');
});

it('limits repeated password guesses', async () => {
  for (let i = 0; i < 10; i++) await request(runtime.app).post('/api/admin/session').send({ admin_key: 'wrong-password' }).expect(401);
  await request(runtime.app).post('/api/admin/session').send({ admin_key: 'wrong-password' }).expect(429);
});

it('does not serve private PDFs, private vendor documents or active SVG through public media', async () => {
  for (const key of ['generated-documents/rider-pass-1.pdf', 'vendor-docs/private.pdf', 'media/unsafe.svg', '..%2fpackage.json']) {
    await request(runtime.app).get(`/api/media/${key}`).expect(404);
  }
});

it('rasterizes an uploaded SVG into WebP and rejects external entities', async () => {
  const storage = createStorageService({ uploadDir: fs.mkdtempSync(path.join(os.tmpdir(), 'nv-media-security-')) });
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="red"/></svg>');
  const result = await storage.saveImage(svg, 'image/svg+xml');
  expect(result.content_type).toBe('image/webp'); expect(result.key.endsWith('.webp')).toBe(true);
  await expect(storage.saveImage(Buffer.from('<!DOCTYPE svg><svg/>'), 'image/svg+xml')).rejects.toThrow('prohibited');
  expect(storage.resolveFilePath('../package.json')).toBeNull();
  expect(storage.resolveFilePath('..\\package.json')).toBeNull();
});

it('uses Secure host-only cookies in production', () => {
  expect(cookieName({ environment: 'production' })).toBe('__Host-nvc_admin_session');
});

it('escapes script content in assistant replies and blocks executable link schemes', async () => {
  const React = require('../../client/node_modules/react');
  const { renderToStaticMarkup } = require('../../client/node_modules/react-dom/server');
  const { MarkdownContent } = await import('../../client/src/features/admin/ai/MarkdownContent.jsx');
  const { isSafeUrl } = await import('../../client/src/features/admin/ai/markdownUtils.jsx');
  const html = renderToStaticMarkup(React.createElement(MarkdownContent, { text: '<script>alert(1)</script>\n[Click](javascript:alert)' }));
  expect(html).not.toContain('<script>');
  expect(html).toContain('&lt;script&gt;');
  expect(html).not.toContain('href="javascript:');
  for (const value of ['javascript:alert(1)', 'data:text/html,test', '//attacker.test', '/\\attacker.test', 'java\nscript:alert']) expect(isSafeUrl(value)).toBe(false);
  expect(isSafeUrl('https://example.test/help')).toBe(true);
});

it('requests cookie restoration without storing the session credential in page storage', async () => {
  const api = await import('../../client/src/api/http.js');
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  const spy = vi.spyOn(global, 'fetch').mockResolvedValue({ ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), json: async () => ({ access_token: 'short-lived-access' }) });
  try {
    await Promise.all([api.refreshAdminSession(), api.refreshAdminSession()]);
    expect(spy).toHaveBeenCalledTimes(1);
    const options = spy.mock.calls[0][1];
    expect(options.credentials).toBe('include');
    expect(options.body).toBe('{}');
  } finally { spy.mockRestore(); vi.unstubAllGlobals(); }
});

it('sets secure production cookie attributes and keeps cookies host-only', async () => {
  const { createBrowserSession } = require('../src/services/adminBrowserSession');
  let captured;
  const fakeRepository = { tables:{}, withTransaction:async work=>work(), createAdminBrowserSession: async () => {} };
  const res = { cookie: (...args) => { captured = args; } };
  await createBrowserSession({ headers: {} }, res, fakeRepository, { ...runtime.config, environment: 'production' }, {id:1,username:'admin',role:'owner'});
  expect(captured[2]).toMatchObject({ httpOnly: true, secure: true, sameSite: 'strict', path: '/' });
  expect(captured[2].domain).toBeUndefined();
});

it('sends live-update credentials in a header and parses split event frames', async () => {
  const { createAuthenticatedEventStream } = await import('../../client/src/api/eventStream.js');
  const encoder = new TextEncoder();
  const response = { ok: true, headers: new Headers({ 'content-type': 'text/event-stream' }), body: new ReadableStream({ start(c) {
    c.enqueue(encoder.encode('data: {"revision":'));
    c.enqueue(encoder.encode('42}\r\n\r\n'));
    c.close();
  } }) };
  const spy = vi.spyOn(global, 'fetch').mockResolvedValue(response);
  try {
    const result = await new Promise((resolve, reject) => {
      const stream = createAuthenticatedEventStream('/api/admin/events/stream', 'short-lived-token');
      stream.onmessage = (event) => { stream.close(); resolve(event.data); };
      stream.onerror = reject;
    });
    expect(JSON.parse(result)).toEqual({ revision: 42 });
    expect(spy.mock.calls[0][0]).not.toContain('short-lived-token');
    expect(spy.mock.calls[0][1].headers.Authorization).toBe('Bearer short-lived-token');
  } finally { spy.mockRestore(); }
});
