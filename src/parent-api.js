import { statePath, readState, updatePolicy, verifyPassword } from './store.js';
import { validatePolicy } from './policy.js';

const WINDOW_MS = 60_000;
const MAX_FAILURES = 5;
const MAX_BODY = 4096;
const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const json = (body, status = 200) => Response.json(body, { status, headers });

export function createParentHandler({ path = statePath(), now = Date.now, usage, timeHookAvailable = false } = {}) {
  let failures = [];
  let busy = false;

  function snapshot() {
    const extra = usage ? { usage: usage.snapshot(), timeHookAvailable } : {};
    try {
      const { policy } = readState(path);
      return { state: 'configured', policy, toolMode: 'deny-all', preview: true, ...extra };
    } catch (error) {
      return { state: error.code === 'ENOENT' ? 'uninitialized' : 'unavailable',
        policy: null, toolMode: 'deny-all', preview: true, ...extra };
    }
  }

  return async function handle(request) {
    if (request.method === 'GET') return json(snapshot());
    if (request.method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED' }, 405);

    // No cross-origin writes, no CORS, no cookie/session bearer, no initialization API.
    const origin = request.headers.get('origin');
    const site = request.headers.get('sec-fetch-site');
    if (!origin || origin !== new URL(request.url).origin || (site && site !== 'same-origin')) {
      return json({ error: 'ORIGIN_DENIED' }, 403);
    }
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return json({ error: 'JSON_REQUIRED' }, 415);
    }
    if (Number(request.headers.get('content-length')) > MAX_BODY) return json({ error: 'BODY_TOO_LARGE' }, 413);
    if (busy) return json({ error: 'TRY_LATER' }, 429);
    failures = failures.filter(t => now() - t < WINDOW_MS);
    if (failures.length >= MAX_FAILURES) return json({ error: 'TRY_LATER' }, 429);
    busy = true;
    try {
      const raw = await request.text();
      if (Buffer.byteLength(raw) > MAX_BODY) return json({ error: 'BODY_TOO_LARGE' }, 413);
      let body;
      try { body = JSON.parse(raw); } catch { return json({ error: 'INVALID_REQUEST' }, 400); }
      if (!body || typeof body !== 'object' || Array.isArray(body) ||
          Object.keys(body).some(k => !['password', 'policy'].includes(k)) ||
          typeof body.password !== 'string' || body.password.length > 256) {
        return json({ error: 'INVALID_REQUEST' }, 400);
      }
      let state;
      try { state = readState(path); } catch { return json({ error: 'SETUP_REQUIRED' }, 409); }
      if (!verifyPassword(body.password, state.auth)) {
        failures.push(now());
        return json({ error: 'AUTH_FAILED' }, 403);
      }
      let policy;
      // Legacy CLI/state migration is supported; HTTP writes must use the current full schema.
      if (body.policy?.version !== 2) return json({ error: 'INVALID_POLICY' }, 400);
      try { policy = validatePolicy(body.policy); } catch { return json({ error: 'INVALID_POLICY' }, 400); }
      // updatePolicy rechecks the credential immediately before persistence.
      updatePolicy(path, body.password, policy);
      failures = [];
      return json(snapshot());
    } catch {
      return json({ error: 'UPDATE_FAILED' }, 500);
    } finally {
      busy = false;
    }
  };
}

export function registerParentRoutes(scope, options) {
  const handler = createParentHandler(options);
  scope.effect(() => scope.connection.fetch.register({
    path: '/api/dsh-guard/policy', methods: ['GET', 'POST'],
    requestBody: 'buffered', fetch: handler,
  }));
}
