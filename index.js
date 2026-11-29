import { denyTool, learningPrompt, defaultPolicy } from './src/policy.js';
import { readState } from './src/store.js';
import { registerParentRoutes } from './src/parent-api.js';

export const name = 'dsh-guard';
export const inject = ['tools', 'systemPrompt'];

export function apply(ctx) {
  if (typeof ctx.tools?.guard !== 'function' || typeof ctx.systemPrompt?.section !== 'function') {
    throw new Error('DSH Guard: unsupported Host; refusing to load an unverified protection profile.');
  }

  // Monotonic Host guard: model prompts and ordinary approval listeners cannot override this denial.
  ctx.tools.guard(() => denyTool());

  if (typeof ctx.inject === 'function') {
    ctx.inject(['connection'], scope => registerParentRoutes(scope));
  }

  ctx.systemPrompt.section({
    name: 'dsh-guard:learning',
    order: 900,
    interpolate: false,
    text: () => {
      try {
        return learningPrompt(readState().policy);
      } catch {
        // Missing/corrupt state is treated as the strictest learning profile.
        return learningPrompt({ ...defaultPolicy, mode: 'child', stage: 'primary', entertainment: false });
      }
    },
  });
}
