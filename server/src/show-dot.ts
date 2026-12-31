import { z } from 'zod';

import type { Settings } from './settings.ts';

export const ShowDot = z
  .string()
  .trim()
  .refine((text) => ['true', 'false'].includes(text), 'has to be true or false');

/**
 * Whether Dot is in the setup and in empty lists. Off counts for everyone. When it is on, people can
 * still turn it off for themselves. The error pages always show Dot.
 */
export function openShowDot(settings: Settings) {
  const group = settings({
    name: 'show-dot',
    settings: { showDot: { env: 'SHOW_DOT', rule: ShowDot } },
  });
  return { ...group, current: async () => (await group.read())?.showDot !== 'false' };
}
