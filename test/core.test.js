import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaultPolicy, validatePolicy, denyTool, learningPrompt } from '../src/policy.js';
import { initialize, readState, updatePolicy, hashPassword, verifyPassword } from '../src/store.js';
import { apply } from '../index.js';

test('policy rejects invalid data', () => {
  assert.throws(() => validatePolicy({ ...defaultPolicy, mode: 'admin' }));
  assert.throws(() => validatePolicy({ ...defaultPolicy, entertainment: 'false' }));
});

test('prompt reflects stage and entertainment policy', () => {
  assert.match(learningPrompt(defaultPolicy), /初中/);
  assert.match(learningPrompt(defaultPolicy), /纯娱乐游戏/);
  assert.match(learningPrompt({ ...defaultPolicy, entertainment: true }), /允许适龄/);
});

test('all tool calls are denied in preview', () => {
  for (const name of ['bash', 'read', 'run_code', 'plugin_manager', 'unknown']) {
    assert.ok(denyTool({ definition: { name } }));
  }
});

test('password hashing and verification', () => {
  const password = 'local-test-password';
  const hash = hashPassword(password);
  assert.notEqual(hash.hash, password);
  assert.ok(verifyPassword(password, hash));
  assert.equal(verifyPassword('wrong-password', hash), false);
  assert.notEqual(hash.salt, hashPassword(password).salt);
});

test('state initialization is create-only and updates require parent password', () => {
  const dir = mkdtempSync(join(tmpdir(), 'guard-'));
  try {
    const path = join(dir, 'state.json');
    initialize(path, 'local-test-password', defaultPolicy);
    assert.throws(() => initialize(path, 'other-password', defaultPolicy));
    assert.throws(() => updatePolicy(path, 'wrong-password', { ...defaultPolicy, stage: 'high' }));
    assert.equal(readState(path).policy.stage, 'middle');
    updatePolicy(path, 'local-test-password', { ...defaultPolicy, stage: 'high' });
    assert.equal(readState(path).policy.stage, 'high');
    writeFileSync(path, 'broken');
    assert.throws(() => readState(path));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('adapter installs monotonic guard and dynamic prompt on mock Host', t => {
  const dir = mkdtempSync(join(tmpdir(), 'guard-adapter-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let guard;
  const sections = [];
  apply({
    tools: { guard(fn) { guard = fn; }, getAll() { return []; } },
    systemPrompt: { section(value) { sections.push(value); } },
    on() {},
  }, { statePath: join(dir, 'state.json') });
  assert.ok(guard({ name: 'run_code', definition: { name: 'run_code' } }));
  assert.equal(typeof sections[0].text(), 'string');
  assert.equal(typeof sections[1].text, 'string');
});

test('adapter refuses unsupported Host APIs', () => {
  assert.throws(() => apply({ tools: {}, systemPrompt: {} }));
});
