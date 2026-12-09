import { readFileSync } from 'node:fs';

export const name = 'gemini-cache-kit-policy';
export const inject = ['systemPrompt'];
const policy = readFileSync(new URL('./POLICY.md', import.meta.url), 'utf8').trim();
const gemini = /^(?:[^/]+\/)*gemini-(?:4-)?(?:neon|hydrogen)(?:-[a-z0-9]+)*$/i;

export function apply(ctx) {
  ctx.systemPrompt.section({
    name,
    order: 900,
    interpolate: false,
    text({ modelSelection, agent }) {
      const model = modelSelection?.model ?? agent?.options?.model;
      return typeof model === 'string' && gemini.test(model) ? policy : '';
    },
  });
}
