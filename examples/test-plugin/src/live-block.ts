import { z } from 'zod';

import type { PageBlock } from '@vocator/plugin-kit/server';

const Settings = z.object({
  /** What visitors read when the script did not run, and after it did. */
  without: z.string().max(200).default(''),
  works: z.string().max(200).default(''),
  /** Shows a page of another website, which only works with `websites` in the package.json. */
  frame: z.boolean().default(false),
});

/** Shows whether `page.ts` runs on a landing page. */
export const liveBlock: PageBlock<z.infer<typeof Settings>> = {
  settings: Settings,
  findProblems: ({ without, works }) =>
    without.trim() && works.trim()
      ? []
      : [{ text: 'write both texts.', texts: { nl: 'schrijf beide teksten.' } }],
  draw: ({ without, works, frame }, { text }) => `
    <p class="test-plugin-live" role="status" data-works="${text(works)}">${text(without)}</p>
    <button type="button" class="test-plugin-follow" hidden></button>
    ${frame ? `<iframe class="test-plugin-frame" src="https://example.com" title="${text(works)}"></iframe>` : ''}`,
  css: '.test-plugin-live{font-weight:700}.test-plugin-frame{width:100%;height:200px;border:0}',
};
