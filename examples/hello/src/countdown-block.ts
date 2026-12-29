import { z } from 'zod';

import type { PageBlock } from '@vocator/plugin-kit/server';

const Settings = z.object({
  /** Such as `2027-05-01`, or empty while someone still has to choose it. */
  day: z.union([z.iso.date(), z.literal('')]).default(''),
  label: z.string().max(200).default(''),
});

/**
 * A block for landing pages only. Without JavaScript, it says which day it is about. With it,
 * `page.ts` says how many days that still is.
 */
export const countdownBlock: PageBlock<z.infer<typeof Settings>> = {
  settings: Settings,

  findProblems: ({ day }) =>
    day ? [] : [{ text: 'choose a day.', texts: { nl: 'kies een dag.' } }],

  draw: ({ day, label }, { text }) => `
    ${label.trim() && `<p>${text(label)}</p>`}
    <p class="hello-days"><time datetime="${text(day)}">${text(day)}</time></p>`,

  // There is no `style` on an element, because browsers refuse that on a landing page.
  css: '.hello-days{font-size:2em;line-height:1.3;font-weight:700}',
};
