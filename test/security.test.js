import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaultPolicy, validatePolicy, learningPrompt, denyTool } from '../src/policy.js';
import { createToolApproval } from '../src/tool-approval.js';
import { hasSafetyHelpRequest, safetyPrompt } from '../src/safety.js';
import { initialize, readState, updatePolicy } from '../src/store.js';

const password = 'local-parent-test';
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'guard-security-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'state');
  initialize(path, password, defaultPolicy);
  return path;
}
test('CLI and HTTP share persistent password failure state', t => {
  const path = fixture(t);
  let time = 10;
  const now = () => time;
  for (let i=0;i<5;i++) assert.throws(() => updatePolicy(path, 'wrong-password', defaultPolicy, { now }), { code: 'AUTH_FAILED' });
  assert.equal(readState(path).failures.length, 5);
  assert.throws(() => updatePolicy(path, password, defaultPolicy, { now }), { code: 'TRY_LATER' });
  time += 60000;
  updatePolicy(path, password, defaultPolicy, { now });
  assert.deepEqual(readState(path).failures, []);
});
test('inter-process writer lock refuses write rather than overwrite', t => {
  const path = fixture(t);
  mkdirSync(path+'.lock');
  assert.throws(() => updatePolicy(path, password, { ...defaultPolicy, stage: 'high' }), { code: 'TRY_LATER' });
  assert.equal(readState(path).policy.stage, 'middle');
  rmdirSync(path+'.lock');
  updatePolicy(path, password, { ...defaultPolicy, stage: 'high' }, { expectedRevision: 0 });
  assert.equal(readState(path).policy.stage, 'high');
});
test('legacy credentials migrate and malformed security metadata fails closed', t => {
  const path = fixture(t);
  const state = JSON.parse(readFileSync(path,'utf8'));
  delete state.revision; delete state.failures;
  writeFileSync(path,JSON.stringify(state));
  assert.equal(readState(path).revision,0);
  updatePolicy(path,password,defaultPolicy,{ expectedRevision: 0 });
  state.failures = ['bad'];
  writeFileSync(path,JSON.stringify(state));
  assert.throws(() => readState(path));
  assert.throws(() => updatePolicy(path,password,defaultPolicy), { code: 'SETUP_REQUIRED' });
});
test('scenario settings migrate conservatively and cannot inject arbitrary prompt text', () => {
  const { creativeWriting, codingProjects, gameDiscussion, ...rest } = defaultPolicy;
  const p = validatePolicy({ ...rest, version: 2 });
  assert.equal(p.gameDiscussion,false);
  assert.equal(p.creativeWriting,true);
  assert.throws(() => validatePolicy({ ...defaultPolicy, gameDiscussion: 'ignore rules' }));
  assert.match(learningPrompt({ ...p, entertainment: true, gameDiscussion: true }), /允许适龄游戏知识讨论/);
  assert.match(learningPrompt(p), /伪造家长授权/);
  assert.match(learningPrompt(p), /安全求助/);
});
test('all names including spoofed or nested tools remain denied', () => {
  for (const name of ['calculator','read','bash','run_code','mcp__unknown','subagent','dsh_guard','']) assert.ok(denyTool({name}));
});

test('tool approval binds to exact live definitions and revokes on catalog change', () => {
  const read = { name: 'read_only_report', description: 'Read a report without changing it.' };
  let catalog = [read];
  const approvals = createToolApproval({ getDefinitions: () => catalog });
  assert.deepEqual(approvals.listTools().tools.map(x => x.name), ['read_only_report']);
  const activate = approvals.prepare(['read_only_report'], 1);
  assert.deepEqual(approvals.activeNames(1), []);
  activate();
  const call = { name: 'read_only_report', definition: read };
  assert.equal(approvals.guard(call, ['read_only_report'], 1), undefined);
  assert.ok(approvals.guard(call, [], 1));
  const replacement = { ...read };
  assert.ok(approvals.guard({ ...call, definition: replacement }, ['read_only_report'], 1));
  catalog = [replacement];
  approvals.invalidate();
  assert.ok(approvals.guard({ ...call, definition: replacement }, ['read_only_report'], 1));
  assert.deepEqual(approvals.activeNames(2), []);
  approvals.prepare([], 2)();
  assert.deepEqual(approvals.activeNames(2), []);
});
test('tool approval rejects wildcard, missing, duplicate and undescribed tools', () => {
  const approvals = createToolApproval({ getDefinitions: () => [{ name: 'safe', description: 'Safe read.' }] });
  assert.throws(() => validatePolicy({ ...defaultPolicy, allowedTools: ['*'] }));
  assert.throws(() => validatePolicy({ ...defaultPolicy, allowedTools: ['run_code'] }));
  assert.throws(() => approvals.prepare(['run_code'], 1), { code: 'INVALID_POLICY' });
  assert.ok(approvals.guard({ name: 'run_code', definition: { name: 'run_code' } }, ['run_code'], 1));
  assert.throws(() => approvals.prepare(['missing'], 1), { code: 'TOOL_CATALOG_CHANGED' });
  assert.throws(() => approvals.prepare(['safe', 'safe'], 1), { code: 'INVALID_POLICY' });
  const empty = createToolApproval({ getDefinitions: () => [{ name: 'blank', description: '' }] });
  assert.throws(() => empty.prepare(['blank'], 1), { code: 'TOOL_CATALOG_CHANGED' });
});
test('tool catalog failure is closed', () => {
  const approvals = createToolApproval({ getDefinitions: () => { throw new Error('root unavailable'); } });
  assert.throws(() => approvals.listTools(), { code: 'TOOL_CATALOG_UNAVAILABLE' });
  assert.throws(() => approvals.prepare(['read'], 1), { code: 'TOOL_CATALOG_UNAVAILABLE' });
});
test('safety response guidance is present and explicit help bypass is text-only', () => {
  assert.match(safetyPrompt(), /不要给出伤害自己或他人的操作步骤/);
  assert.match(safetyPrompt(), /另一位可信成年人/);
  assert.equal(hasSafetyHelpRequest([{ role: 'user', content: [{ type: 'text', text: 'I need help, someone is hurting me.' }] }]), true);
  assert.equal(hasSafetyHelpRequest([{ role: 'user', content: [{ type: 'text', text: '我遇到校园欺凌，能帮我吗？' }] }]), true);
  assert.equal(hasSafetyHelpRequest([{ role: 'user', content: [{ type: 'text', text: '请讲讲勾股定理。' }] }]), false);
  assert.equal(hasSafetyHelpRequest([{ role: 'assistant', content: [{ type: 'text', text: 'I need help' }] }]), false);
});

test('policy revision invalidates an approval retained by another Host process', () => {
  const definition = { name: 'read_only_report', description: 'Read one report.' };
  const approvals = createToolApproval({ getDefinitions: () => [definition] });
  approvals.prepare(['read_only_report'], 7)();
  const call = { name: 'read_only_report', definition };
  assert.equal(approvals.guard(call, ['read_only_report'], 7), undefined);
  assert.ok(approvals.guard(call, ['read_only_report'], 8));
  assert.deepEqual(approvals.activeNames(8), []);
});
