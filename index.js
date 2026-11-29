import { denyTool, learningPrompt, defaultPolicy, stepDenial } from './src/policy.js';
import { readState, statePath } from './src/store.js';
import { registerParentRoutes } from './src/parent-api.js';
import { createUsage } from './src/usage.js';

export const name = 'dsh-guard';
export const inject = ['tools', 'systemPrompt'];

export function apply(ctx, config = {}) {
  if (typeof ctx.tools?.guard !== 'function' || typeof ctx.systemPrompt?.section !== 'function') {
    throw new Error('DSH Guard: unsupported Host; refusing to load an unverified protection profile.');
  }
  const path = config.statePath ?? statePath();
  const usage = createUsage({ path: path + '.usage' });
  const strict = { ...defaultPolicy, mode: 'child', stage: 'primary', entertainment: false };
  const policy = () => readState(path).policy;
  ctx.tools.guard(() => { usage.deny('tool'); return denyTool(); });

  if (typeof ctx.on === 'function') {
    ctx.on('agent/pre-step', async ({ signal }, next) => {
      const decision = await next();
      if (decision.kind === 'reject' || signal?.aborted) return decision;
      let reason;
      try {
        const p = policy();
        const stats = usage.snapshot();
        reason = stepDenial(p, new Date(), stats.healthy ? stats.modelMs : Infinity);
      } catch {
        // An absent or unreadable policy cannot silently unlock model use.
        reason = 'state_unavailable';
      }
      if (!reason) return decision;
      usage.deny(reason);
      return { kind: 'reject' };
    });
    ctx.on('agent/assistant-stream', ({ agent, frame }) => {
      if (frame.type === 'start') usage.start(agent);
      else if (frame.type === 'end') usage.end(agent);
    });
    ctx.on('agent/disposed', ({ agent }) => usage.end(agent));
  }
  if (typeof ctx.inject === 'function') {
    ctx.inject(['connection'], scope => registerParentRoutes(scope, { path, usage,
      timeHookAvailable: typeof ctx.on === 'function' }));
  }
  ctx.systemPrompt.section({
    name: 'dsh-guard:learning', order: 900, interpolate: false,
    text: () => { try { return learningPrompt(policy()); } catch { return learningPrompt(strict); } },
  });
}
