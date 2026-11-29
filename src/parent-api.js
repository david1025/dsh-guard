import { statePath, readState, updatePolicy } from './store.js';

const MAX_BODY = 16_384;
const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const json = (body, status = 200) => Response.json(body, { status, headers });

export function createParentHandler({ path = statePath(), now = Date.now, usage, timeHookAvailable = false,
  listTools, activeToolNames, prepareToolApproval } = {}) {
  let busy = false;

  function snapshot() {
    const extra = usage ? { usage: usage.snapshot(), timeHookAvailable } : {};
    if (listTools) { try { extra.toolCatalog = listTools(); } catch { extra.toolCatalog = { available: false, tools: [] }; } }
    try {
      const { policy, revision } = readState(path);
      if (activeToolNames) { try { extra.activeToolNames = activeToolNames(revision); } catch { extra.activeToolNames = []; } }
      return { state: 'configured', policy, revision, toolMode: 'parent-allowlist', preview: true, ...extra };
    } catch (error) {
      if (activeToolNames) extra.activeToolNames = [];
      return { state: error.code === 'ENOENT' ? 'uninitialized' : 'unavailable',
        policy: null, revision: null, toolMode: 'parent-allowlist', preview: true, ...extra };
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
    busy = true;
    try {
      const raw = await request.text();
      if (Buffer.byteLength(raw) > MAX_BODY) return json({ error: 'BODY_TOO_LARGE' }, 413);
      let body;
      try { body = JSON.parse(raw); } catch { return json({ error: 'INVALID_REQUEST' }, 400); }
      if (!body || typeof body !== 'object' || Array.isArray(body) ||
          Object.keys(body).some(k => !['password', 'policy', 'expectedRevision'].includes(k)) ||
          typeof body.password !== 'string' || body.password.length > 256 ||
          !Number.isSafeInteger(body.expectedRevision) || body.expectedRevision < 0) {
        return json({ error: 'INVALID_REQUEST' }, 400);
      }
      if (body.policy?.version !== 4) return json({ error: 'INVALID_POLICY' }, 400);
      updatePolicy(path, body.password, body.policy, { expectedRevision: body.expectedRevision, now,
        beforeCommit: (policy, state, nextRevision) => {
          if (prepareToolApproval) return prepareToolApproval(policy.allowedTools, nextRevision);
          if (policy.allowedTools.length) throw Object.assign(new Error('Tool catalog unavailable'), { code: 'TOOL_CATALOG_UNAVAILABLE' });
          return () => {};
        } });
      return json(snapshot());
    } catch (error) {
      const status = { AUTH_FAILED: 403, TRY_LATER: 429, SETUP_REQUIRED: 409,
        STALE_POLICY: 409, INVALID_POLICY: 400, TOOL_CATALOG_UNAVAILABLE: 409,
        TOOL_CATALOG_CHANGED: 409, TOOL_CATALOG_AMBIGUOUS: 409 };
      const code = error.code;
      if (Object.hasOwn(status, code)) return json({ error: code }, status[code]);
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
