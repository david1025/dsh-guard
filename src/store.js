import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, renameSync, unlinkSync, linkSync, rmdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';
import { validatePolicy } from './policy.js';

export const statePath = () => join(homedir(), '.dsh-guard', 'state.json');
const validPassword = password => typeof password === 'string' && password.length >= 10 && password.length <= 256;

export function hashPassword(password) {
  if (!validPassword(password)) throw new Error('Parent password must contain 10–256 characters');
  const salt = randomBytes(16).toString('hex');
  return { salt, hash: scryptSync(password, salt, 64).toString('hex') };
}

export function verifyPassword(password, auth) {
  if (!validPassword(password) || !auth ||
      !/^[a-f0-9]{32}$/.test(auth.salt) || !/^[a-f0-9]{128}$/.test(auth.hash)) return false;
  return timingSafeEqual(scryptSync(password, auth.salt, 64), Buffer.from(auth.hash, 'hex'));
}

export function readState(path = statePath()) {
  const state = JSON.parse(readFileSync(path, 'utf8'));
  if (!state.auth || !/^[a-f0-9]{32}$/.test(state.auth.salt) ||
      !/^[a-f0-9]{128}$/.test(state.auth.hash)) throw new Error('Invalid parent credentials');
  const revision = state.revision === undefined ? 0 : state.revision;
  const failures = state.failures === undefined ? [] : state.failures;
  if (!Number.isSafeInteger(revision) || revision < 0 ||
      !Array.isArray(failures) || failures.length > 5 ||
      failures.some(t => !Number.isSafeInteger(t) || t < 0)) throw new Error('Invalid parent security state');
  return { policy: validatePolicy(state.policy), auth: state.auth, revision, failures };
}

function persist(path, state, create) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temp = `${path}.${randomBytes(12).toString('hex')}.tmp`;
  try {
    writeFileSync(temp, JSON.stringify(state, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    if (create) linkSync(temp, path);
    else renameSync(temp, path);
  } finally {
    try { unlinkSync(temp); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

export function initialize(path, password, policy) {
  persist(path, { policy: validatePolicy(policy), auth: hashPassword(password), revision: 0, failures: [] }, true);
}

const fault = (code, message) => Object.assign(new Error(message), { code });

// mkdir is an atomic inter-process lock. A crashed writer leaves a lock that must
// be inspected and cleared by a trusted administrator with all writers stopped.
export function updatePolicy(path, password, policy, { expectedRevision, now = Date.now, beforeCommit } = {}) {
  const lock = path + '.lock';
  try { mkdirSync(lock, { mode: 0o700 }); }
  catch (error) {
    if (error.code === 'EEXIST') throw fault('TRY_LATER', 'Parent state is busy or requires trusted recovery');
    if (error.code === 'ENOENT') throw fault('SETUP_REQUIRED', 'Parent setup required');
    throw error;
  }
  try {
    let state;
    try { state = readState(path); } catch { throw fault('SETUP_REQUIRED', 'Parent setup required'); }
    const time = now();
    if (!Number.isSafeInteger(time) || time < 0) throw fault('TRY_LATER', 'Invalid system clock');
    const failures = state.failures.filter(t => time < t || time - t < 60_000);
    if (failures.length >= 5) throw fault('TRY_LATER', 'Too many password attempts');
    if (!verifyPassword(password, state.auth)) {
      persist(path, { ...state, failures: [...failures, time] }, false);
      throw fault('AUTH_FAILED', 'Parent authentication failed');
    }
    if (expectedRevision !== undefined && expectedRevision !== state.revision) {
      throw fault('STALE_POLICY', 'Policy changed; reload before saving');
    }
    let validated;
    try { validated = validatePolicy(policy); } catch { throw fault('INVALID_POLICY', 'Invalid guard policy'); }
    if (state.revision >= Number.MAX_SAFE_INTEGER) throw fault('UPDATE_FAILED', 'Policy revision exhausted');
    const nextRevision = state.revision + 1;
    const activate = beforeCommit?.(validated, state, nextRevision);
    persist(path, { ...state, policy: validated, revision: nextRevision, failures: [] }, false);
    if (typeof activate === 'function') activate();
  } finally {
    rmdirSync(lock);
  }
}
