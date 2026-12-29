// @ts-expect-error It has no types.
import { BodyComponent } from 'mjml-core';
import { z } from 'zod';

import type { EmailBlock, PageBlock } from '@vocator/plugin-kit/server';

const Settings = z.object({
  /** Text with merge tags. */
  text: z.array(z.looseObject({ type: z.string() })).default([]),
  link: z.string().max(2000).default(''),
});
type Settings = z.infer<typeof Settings>;

/** An MJML component of the plugin itself. */
class Badge extends (BodyComponent as new () => { getAttribute(name: string): string }) {
  static componentName = 'mj-test-plugin-badge';

  static allowedAttributes = { color: 'color', 'css-class': 'string' };

  render() {
    return `<tr><td class="test-plugin-badge" style="color:${this.getAttribute('color')}">◆ ◆ ◆</td></tr>`;
  }
}

const findProblems = ({ text }: Settings) =>
  text.length
    ? []
    : [{ text: 'write the text of the badge.', texts: { nl: 'schrijf de tekst van de badge.' } }];

/** The same block for emails and landing pages, with merge tags and a link. */
export const badgeInEmail: EmailBlock<Settings> = {
  settings: Settings,
  findProblems,
  components: [Badge],
  draw({ text, link }, tools) {
    const words = tools.text(text);
    const href = tools.link(link);
    return [
      { tagName: 'mj-test-plugin-badge', attributes: { color: tools.look.linkColor } },
      { tagName: 'mj-text', content: href ? `<a href="${href}">${words}</a>` : words },
    ];
  },
  plain: ({ text, link }, tools) => [tools.text(text), tools.link(link)].filter(Boolean).join(' '),
};

export const badgeOnPage: PageBlock<Settings> = {
  settings: Settings,
  findProblems,
  draw({ text, link }, tools) {
    const words = tools.text(text);
    const href = tools.link(link);
    return `<p class="test-plugin-badge">${href ? `<a href="${href}">${words}</a>` : words}</p>`;
  },
  css: '.test-plugin-badge{padding:12px;border:2px dashed currentColor;text-align:center}',
};
