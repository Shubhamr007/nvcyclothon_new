const React = require('../../client/node_modules/react');
const { renderToStaticMarkup } = require('../../client/node_modules/react-dom/server');

let resolveApiBaseUrl, sessionRecoveryMessage, AdminLogin;
beforeAll(async () => {
  ({ resolveApiBaseUrl } = await import('../../client/src/api/apiBase.js'));
  ({ sessionRecoveryMessage } = await import('../../client/src/features/admin/sessionRecovery.js'));
  ({ AdminLogin } = await import('../../client/src/features/admin/components/AdminLogin.jsx'));
});

it.each(['http://localhost:5173', 'http://localhost:5174', 'http://127.0.0.1:5174'])(
  'uses the same-origin development proxy for cookie sessions on %s', (pageOrigin) => {
    expect(resolveApiBaseUrl('http://127.0.0.1:8000', { development: true, pageOrigin })).toBe('');
    expect(resolveApiBaseUrl('http://localhost:8000/', { development: true, pageOrigin })).toBe('');
  }
);

it('preserves production API configuration and explicit remote or nonstandard local backends', () => {
  expect(resolveApiBaseUrl('https://api.nvcyclothon.com/', { development: false, pageOrigin: 'https://nvcyclothon.com' })).toBe('https://api.nvcyclothon.com');
  expect(resolveApiBaseUrl('https://api.example.test', { development: true, pageOrigin: 'http://localhost:5174' })).toBe('https://api.example.test');
  expect(resolveApiBaseUrl('http://localhost:9000', { development: true, pageOrigin: 'http://localhost:5174' })).toBe('http://localhost:9000');
});

it('treats an expired or missing session as a normal sign-in state', () => {
  expect(sessionRecoveryMessage({ status: 401 })).toBe('');
});

it.each([0, 403, 404, 408, 500, 502, 503])('keeps password login and restoration retry available after error %s', (status) => {
  const html = renderToStaticMarkup(React.createElement(AdminLogin, {
    onLogin() {}, onRetrySession() {}, message: '', loading: false,
    sessionNotice: sessionRecoveryMessage({ status }),
  }));
  expect(html).toContain('type="password"');
  expect(html).toContain('Sign in to workspace');
  expect(html).toContain('Retry session restoration');
});
