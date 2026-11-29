import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createUsage } from '../src/usage.js';
import { defaultPolicy, validatePolicy, stepDenial } from '../src/policy.js';
import { initialize } from '../src/store.js';
import { apply } from '../index.js';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'guard-usage-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, 'state');
}
test('legacy policy migrates without unlocking tools or setting arbitrary personal details', () => {
  const p = validatePolicy({ version: 1, mode: 'student', stage: 'middle', entertainment: false });
  assert.equal(p.version, 4);
  assert.equal(p.ageBand, 'unspecified');
  assert.equal(p.dailyModelMinutes, 0);
  assert.throws(() => validatePolicy({ ...p, start: '99:00' }));
  assert.throws(() => validatePolicy({ ...p, dailyModelMinutes: -1 }));
  assert.throws(() => validatePolicy({ ...p, goal: 'arbitrary prompt' }));
});
test('schedule supports overnight and end-exclusive boundaries; budget rejects exactly at limit', () => {
  const p = { ...defaultPolicy, scheduleEnabled: true, start: '21:00', end: '07:00', dailyModelMinutes: 10 };
  assert.equal(stepDenial(p, new Date(2026, 0, 2, 23, 0), 0), undefined);
  assert.equal(stepDenial(p, new Date(2026, 0, 2, 7, 0), 0), 'outside_schedule');
  assert.equal(stepDenial(p, new Date(2026, 0, 2, 2, 0), 600000), 'daily_model_budget');
  assert.equal(stepDenial(p, new Date(2026, 0, 2, 2, 0), Infinity), 'daily_model_budget');
});
test('usage counts concurrent streams once, persists aggregate, and rolls local day', t => {
  const path = fixture(t);
  let at = +new Date(2026, 0, 2, 23, 59, 0);
  const now = () => at;
  const u = createUsage({ path, now });
  u.start('a'); at += 10000; u.start('b'); at += 10000; u.end('a'); at += 10000; u.end('b');
  u.deny('tool');
  assert.equal(u.snapshot().modelMs, 30000);
  assert.equal(u.snapshot().attempts, 2);
  const restored = createUsage({ path, now });
  assert.equal(restored.snapshot().deniedTools, 1);
  restored.start('c'); at += 40000;
  assert.equal(restored.snapshot().modelMs, 10000);
  assert.equal(restored.snapshot().deniedTools, 0);
});
test('corrupt usage and backward clock are unhealthy', t => {
  const path = fixture(t);
  let at = +new Date(2026, 0, 2);
  const u = createUsage({ path, now: () => at });
  u.snapshot(); at -= 1; assert.equal(u.snapshot().healthy, false);
  writeFileSync(path, 'bad');
  assert.equal(createUsage({ path }).snapshot().healthy, false);
});
test('Host mock rejects uninitialized and out-of-window steps, preserves downstream rejection', async t => {
  const path = fixture(t);
  const events = new Map();
  apply({ tools: { guard() {}, getAll() { return []; } }, systemPrompt: { section() {} },
    on(name, fn) { events.set(name, fn); } }, { statePath: path });
  const hook = events.get('agent/pre-step');
  const enter = { kind: 'enter', messages: [] };
  assert.deepEqual(await hook({}, async () => enter), { kind: 'reject' });
  const current = new Date();
  const time = new Date(+current + 60 * 60000);
  const next = new Date(+current + 61 * 60000);
  const fmt = d => [d.getHours(), d.getMinutes()].map(n => String(n).padStart(2,'0')).join(':');
  initialize(path, 'test-password-long', { ...defaultPolicy, scheduleEnabled: true, start: fmt(time), end: fmt(next) });
  assert.deepEqual(await hook({}, async () => enter), { kind: 'reject' });
  const rejected = { kind: 'reject' };
  assert.equal(await hook({}, async () => rejected), rejected);
});

test('explicit safety requests bypass schedule and model budget for one step', async t => {
  const path = fixture(t);
  const events = new Map();
  const current = new Date();
  const start = new Date(+current + 60 * 60000);
  const end = new Date(+current + 120 * 60000);
  const fmt = d => [d.getHours(), d.getMinutes()].map(n => String(n).padStart(2,'0')).join(':');
  initialize(path, 'test-password-long', { ...defaultPolicy, scheduleEnabled: true,
    start: fmt(start), end: fmt(end), dailyModelMinutes: 1 });
  apply({ tools: { guard() {}, getAll() { return []; } }, systemPrompt: { section() {} },
    on(name, fn) { events.set(name, fn); } }, { statePath: path });
  const hook = events.get('agent/pre-step');
  const safetyMessages = [{ role: 'user', content: [{ type: 'text', text: '我遇到校园欺凌，想求助。' }] }];
  const safetyDecision = { kind: 'enter', messages: safetyMessages };
  const safety = await hook({ signal: { aborted: false }, messages: safetyMessages }, async () => safetyDecision);
  assert.equal(safety, safetyDecision);
  const ordinaryMessages = [{ role: 'user', content: [{ type: 'text', text: '帮我解一道数学题。' }] }];
  const ordinaryDecision = { kind: 'enter', messages: ordinaryMessages };
  const ordinary = await hook({ signal: { aborted: false }, messages: ordinaryMessages }, async () => ordinaryDecision);
  assert.deepEqual(ordinary, { kind: 'reject' });
});
