import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, renameSync, unlinkSync, linkSync } from 'node:fs';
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
  return { policy: validatePolicy(state.policy), auth: state.auth };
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
  persist(path, { policy: validatePolicy(policy), auth: hashPassword(password) }, true);
}

export function updatePolicy(path, password, policy) {
  const state = readState(path);
  if (!verifyPassword(password, state.auth)) throw new Error('Parent authentication failed');
  persist(path, { policy: validatePolicy(policy), auth: state.auth }, false);
}
