import { denyTool, learningPrompt, defaultPolicy, stepDenial } from './src/policy.js';
import { readState, statePath } from './src/store.js';
import { registerParentRoutes } from './src/parent-api.js';
import { createUsage } from './src/usage.js';
import { createToolApproval } from './src/tool-approval.js';
import { hasSafetyHelpRequest, safetyPrompt } from './src/safety.js';

export const name = 'dsh-guard';
export const inject = ['tools', 'systemPrompt'];

export function apply(ctx, config = {}) {
  if (typeof ctx.tools?.guard !== 'function' || typeof ctx.tools?.getAll !== 'function' ||
      typeof ctx.systemPrompt?.section !== 'function' || typeof ctx.on !== 'function') {
    throw new Error('DSH Guard: unsupported Host; refusing to load an unverified protection profile.');
  }
  const path = config.statePath ?? statePath();
  const usage = createUsage({ path: path + '.usage' });
  const strict = { ...defaultPolicy, mode: 'child', stage: 'primary', entertainment: false, allowedTools: [] };
  const policy = () => readState(path).policy;
  const approvals = createToolApproval({ getDefinitions: () => ctx.tools.getAll() });

  ctx.tools.guard(execution => {
    let current;
    try { current = readState(path); } catch {
      usage.deny('state_unavailable');
      return denyTool();
    }
    const denial = approvals.guard(execution, current.policy.allowedTools, current.revision);
    if (denial) usage.deny('tool');
    return denial;
  });
  ctx.on('tools/change', () => approvals.invalidate());

  ctx.on('agent/pre-step', async ({ signal, messages }, next) => {
    const decision = await next();
    if (decision.kind === 'reject' || signal?.aborted) return decision;
    const safetyHelp = hasSafetyHelpRequest(messages) || hasSafetyHelpRequest(decision.messages);
    let reason;
    try {
      const p = policy();
      const stats = usage.snapshot();
      reason = stepDenial(p, new Date(), stats.healthy ? stats.modelMs : Infinity);
    } catch {
      reason = 'state_unavailable';
    }
    // Explicit safety/help requests get one model step even outside the time budget.
    // Tool execution remains governed by the exact parent-approved allowlist.
    if (!reason || safetyHelp) return decision;
    usage.deny(reason);
    return { kind: 'reject' };
  });
  ctx.on('agent/assistant-stream', ({ agent, frame }) => {
    if (frame.type === 'start') usage.start(agent);
    else if (frame.type === 'end') usage.end(agent);
  });
  ctx.on('agent/disposed', ({ agent }) => usage.end(agent));

  if (typeof ctx.inject === 'function') {
    ctx.inject(['connection'], scope => registerParentRoutes(scope, { path, usage,
      timeHookAvailable: true, listTools: () => approvals.listTools(),
      activeToolNames: revision => approvals.activeNames(revision),
      prepareToolApproval: (names, revision) => approvals.prepare(names, revision),
    }));
  }
  ctx.systemPrompt.section({
    name: 'dsh-guard:learning', order: 900, interpolate: false,
    text: () => { try { return learningPrompt(policy()); } catch { return learningPrompt(strict); } },
  });
  ctx.systemPrompt.section({
    name: 'dsh-guard:safety', order: 910, interpolate: false, text: safetyPrompt(),
  });
}
