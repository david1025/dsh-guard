import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaultPolicy, validatePolicy, learningPrompt, denyTool } from '../src/policy.js';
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
