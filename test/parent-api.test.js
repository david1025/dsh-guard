import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaultPolicy } from '../src/policy.js';
import { initialize, readState } from '../src/store.js';
import { createParentHandler } from '../src/parent-api.js';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const url = 'http://localhost:3080/api/dsh-guard/policy';
const password = 'test-parent-secret';
function post(body, origin = 'http://localhost:3080', extra = {}) {
  return new Request(url, { method: 'POST', headers: { origin, 'content-type': 'application/json', ...extra },
    body: JSON.stringify({ expectedRevision: 0, ...body }) });
}
function fixture(t, configured = true) {
  const dir = mkdtempSync(join(tmpdir(), 'guard-api-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'state.json');
  if (configured) initialize(path, password, defaultPolicy);
  return path;
}

test('GET status omits credentials and cannot initialize via HTTP', async t => {
  const path = fixture(t, false);
  const handle = createParentHandler({ path });
  assert.equal((await (await handle(new Request(url))).json()).state, 'uninitialized');
  assert.equal((await handle(post({ password, policy: defaultPolicy }))).status, 409);
  initialize(path, password, defaultPolicy);
  const result = await (await handle(new Request(url))).json();
  assert.deepEqual(Object.keys(result).sort(), ['policy','preview','state','toolMode','revision'].sort());
  assert.equal(result.state, 'configured');
  assert.equal(JSON.stringify(result).includes(readState(path).auth.hash), false);
});

test('valid password saves; incorrect password and invalid policy cannot change state', async t => {
  const path = fixture(t);
  const handle = createParentHandler({ path });
  const policy = { ...defaultPolicy, mode: 'child' };
  assert.equal((await handle(post({ password: 'wrong-password', policy }))).status, 403);
  assert.equal((await handle(post({ password, policy: { ...policy, stage: 'admin' } }))).status, 400);
  assert.equal(readState(path).policy.mode, 'student');
  assert.equal((await handle(post({ password, policy }))).status, 200);
  assert.equal(readState(path).policy.mode, 'child');
});

test('cross-origin, non-JSON and oversized writes rejected', async t => {
  const handle = createParentHandler({ path: fixture(t) });
  assert.equal((await handle(post({ password, policy: defaultPolicy }, 'https://evil.example'))).status, 403);
  assert.equal((await handle(post({}, undefined, { 'sec-fetch-site': 'cross-site' }))).status, 403);
  assert.equal((await handle(new Request(url, { method: 'POST' }))).status, 403);
  assert.equal((await handle(post({}, undefined, { 'content-type': 'text/plain' }))).status, 415);
  assert.equal((await handle(post({ password: 'x'.repeat(20_000) }))).status, 413);
});

test('persisted password throttling recovers after cooldown even across handler restart', async t => {
  let clock = 1000;
  const path = fixture(t);
  const handle = createParentHandler({ path, now: () => clock });
  for (let i = 0; i < 5; i++) assert.equal((await handle(post({ password: 'wrong-password', policy: defaultPolicy }))).status, 403);
  const restarted = createParentHandler({ path, now: () => clock });
  assert.equal((await restarted(post({ password, policy: defaultPolicy }))).status, 429);
  clock -= 100;
  assert.equal((await restarted(post({ password, policy: defaultPolicy }))).status, 429);
  clock += 60_101;
  assert.equal((await restarted(post({ password, policy: defaultPolicy }))).status, 200);
});

test('corrupt state reports unavailable without exposing disk errors', async t => {
  const path = fixture(t);
  writeFileSync(path, 'broken');
  const handle = createParentHandler({ path });
  assert.equal((await (await handle(new Request(url))).json()).state, 'unavailable');
  assert.equal((await handle(post({ password, policy: defaultPolicy }))).status, 409);
});

test('client bundle registers native panel and sidebar in a mock module loader', () => {
  let module;
  runInNewContext(readFileSync(new URL('../client.js', import.meta.url), 'utf8'), {
    window: { __ModuleLoader__: { load(spec) { assert.equal(spec.id, 'dsh-guard'); module = spec.factory(() => ({})); } } },
  });
  const slots = [];
  let disposed = 0;
  let cleanup;
  module.apply({
    slots: { inject(name, register) { slots.push(name); return register(); },
      register() { return () => disposed++; } },
    layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }) } },
    effect(fn) { cleanup = fn(); },
  });
  assert.deepEqual(slots, ['main', 'sidebar.panellist']);
  cleanup();
  assert.equal(disposed, 2);
});

test('stale tabs cannot overwrite a newer policy', async t => {
  const path = fixture(t);
  const first = createParentHandler({ path });
  const second = createParentHandler({ path });
  assert.equal((await first(post({ password, policy: { ...defaultPolicy, stage: 'high' } }))).status, 200);
  const stale = await second(post({ password, policy: { ...defaultPolicy, stage: 'primary' } }));
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).error, 'STALE_POLICY');
  assert.equal(readState(path).policy.stage, 'high');
  assert.equal((await second(post({ password, expectedRevision: 1, policy: { ...defaultPolicy, stage: 'primary' } }))).status, 200);
  assert.equal(readState(path).revision, 2);
});
test('unknown or missing revision and obsolete HTTP policy are rejected', async t => {
  const handle = createParentHandler({ path: fixture(t) });
  assert.equal((await handle(post({ password, expectedRevision: null, policy: defaultPolicy }))).status, 400);
  assert.equal((await handle(post({ password, policy: { ...defaultPolicy, version: 3 } }))).status, 400);
});

test('parent API returns tool catalog and activates only password-approved exact definitions', async t => {
  const path = fixture(t);
  const definition = { name: 'read_only_report', description: 'Read one report.' };
  const { createToolApproval } = await import('../src/tool-approval.js');
  const approvals = createToolApproval({ getDefinitions: () => [definition] });
  const handle = createParentHandler({ path, listTools: () => approvals.listTools(),
    activeToolNames: revision => approvals.activeNames(revision), prepareToolApproval: (names, revision) => approvals.prepare(names, revision) });
  const initial = await (await handle(new Request(url))).json();
  assert.equal(initial.toolCatalog.available, true);
  assert.deepEqual(initial.activeToolNames, []);
  const policy = { ...defaultPolicy, allowedTools: ['read_only_report'] };
  const saved = await handle(post({ password, policy }));
  assert.equal(saved.status, 200);
  assert.deepEqual((await saved.json()).activeToolNames, ['read_only_report']);
  assert.equal(approvals.guard({ name: definition.name, definition }, policy.allowedTools, 1), undefined);
  approvals.invalidate();
  assert.ok(approvals.guard({ name: definition.name, definition }, policy.allowedTools, 1));
});
