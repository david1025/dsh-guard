import { mkdirSync, readFileSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomBytes } from 'node:crypto';
import { statePath } from './store.js';

const dayKey = now => { const d = new Date(now); return [d.getFullYear(), d.getMonth()+1, d.getDate()].map((n,i)=>i ? String(n).padStart(2,'0') : String(n)).join('-'); };
const empty = day => ({ day, modelMs: 0, attempts: 0, deniedTools: 0, deniedSteps: 0, lastDenial: null });
const counts = ['modelMs', 'attempts', 'deniedTools', 'deniedSteps'];
const reasons = ['tool', 'outside_schedule', 'daily_model_budget', 'state_unavailable'];
const valid = x => x && /^\d{4}-\d{2}-\d{2}$/.test(x.day) &&
  counts.every(k => Number.isSafeInteger(x[k]) && x[k] >= 0) &&
  (x.lastDenial === null || reasons.includes(x.lastDenial));

export function createUsage({ path = statePath() + '.usage', now = Date.now } = {}) {
  let data;
  let healthy = true;
  let last = now();
  const active = new Set();
  try {
    data = JSON.parse(readFileSync(path, 'utf8'));
    if (!valid(data)) throw new Error('Invalid usage');
  } catch (err) {
    data = empty(dayKey(last));
    if (err.code !== 'ENOENT') healthy = false;
  }
  function save() {
    if (!healthy) return;
    let temp;
    try {
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
      temp = path + '.' + randomBytes(8).toString('hex') + '.tmp';
      writeFileSync(temp, JSON.stringify(data), { flag: 'wx', mode: 0o600 });
      renameSync(temp, path);
    } catch { healthy = false; }
    finally { if (temp) try { unlinkSync(temp); } catch {} }
  }
  // One Host process. Concurrent streams count as one active interval, not N intervals.
  function tick() {
    const at = now();
    const day = dayKey(at);
    if (at < last || day < data.day) healthy = false;
    if (day > data.day) {
      const midnight = new Date(at); midnight.setHours(0, 0, 0, 0);
      data = empty(day);
      if (active.size) data.modelMs = Math.max(0, at - Math.max(last, +midnight));
    } else if (day === data.day && active.size) data.modelMs += Math.max(0, at - last);
    last = at;
  }
  return {
    start(agent) { tick(); if (!active.has(agent)) { active.add(agent); data.attempts++; } save(); },
    end(agent) { tick(); active.delete(agent); save(); },
    deny(reason) {
      tick();
      if (!reasons.includes(reason)) return;
      data[reason === 'tool' ? 'deniedTools' : 'deniedSteps']++;
      data.lastDenial = reason;
      save();
    },
    snapshot() { tick(); save(); return { ...data, healthy, activeStreams: active.size }; },
  };
}
