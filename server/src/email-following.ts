import { z } from 'zod';

import type { Content } from './email-content.ts';
import type { Settings } from './settings.ts';

/** Per person, only in the totals, or not at all. */
export const opensWays = ['person', 'totals', 'off'] as const;
export type OpensWay = (typeof opensWays)[number];

/** So long after a click it is clear whether a person did it, in milliseconds. */
export const usualPatience = 10_000;

export const Following = {
  opens: z.enum(opensWays, 'has to be person, totals or off'),
  clicks: z.enum(['on', 'off'], 'has to be on or off'),
};

/** What Vocator counts in emails when the email itself says nothing about it. */
export function openFollowing(settings: Settings) {
  const opens = settings({
    name: 'mail.opens',
    settings: { way: { env: 'MAIL_OPENS', rule: Following.opens } },
  });
  const clicks = settings({
    name: 'mail.clicks',
    settings: { way: { env: 'MAIL_CLICKS', rule: Following.clicks } },
  });
  return {
    ...{ opens, clicks },
    current: async () => ({
      opens: (await opens.read())?.way ?? ('totals' as const),
      /** Only what a new email starts with. */
      clicks: ((await clicks.read())?.way ?? 'on') === 'on',
    }),
  };
}
export type EmailFollowing = ReturnType<typeof openFollowing>;

/** What counts for one email. */
export const followingOf = (
  { clicks = true, opens }: Pick<Content, 'clicks' | 'opens'>,
  settings: { opens: OpensWay },
) => ({ clicks, opens: opens ?? settings.opens });
