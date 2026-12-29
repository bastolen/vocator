import type { Leaf } from '../email-content.ts';
import type { Node } from '../email-render.ts';

type Spacer = Extract<Leaf, { type: 'spacer' }>;

/** Empty space. */
export const drawSpacer = ({ height }: Spacer, attributes: Record<string, string>): Node => ({
  tagName: 'mj-spacer',
  attributes: { height: `${height}px`, ...attributes },
});

/**
 * MJML puts a character in a spacer, and a screen reader could stop there. MJML can add attributes
 * itself, but then an empty paragraph becomes `<p/>`, which never ends.
 */
export const hideSpacers = (html: string) =>
  html.replace(/(<div\b[^>]*)>(?=&#8202;<\/div>)/g, '$1 aria-hidden="true">');
