import { createRequire } from 'node:module';

import { only, px, writeBorder, writeSides } from '../email-attributes.ts';
import { standardOverlay, type Cover } from '../email-content.ts';
import type { Node, Tools } from '../email-render.ts';
import type { Final, Group } from '../email-style.ts';
import { sure } from '../sure.ts';

/** What this uses of a component of MJML. The package has no types, and is made for `require`. */
interface Component {
  context: { containerWidth: string };
  props: { children: Node[] };
  getAttribute(name: string): string | undefined;
  getShorthandAttrValue(attribute: string, side: 'left' | 'right' | 'top' | 'bottom'): number;
  getShorthandBorderValue(side: 'left' | 'right'): number;
  htmlAttributes(attributes: Record<string, unknown>): string;
  renderChildren(children: Node[]): string;
}

const BodyComponent: new () => Component = createRequire(import.meta.url)(
  'mjml-core',
).BodyComponent;

/**
 * Sections on a picture, in a column. The colour under the picture is also the one over it. So the
 * text is readable in Outlook on Windows, which does not show a picture behind text, and for people
 * who do not load pictures. This is not `mj-hero`, because that only fits outside columns and has no
 * columns in it, and Outlook would show its picture without the colour over it.
 */
export class MjCover extends BodyComponent {
  static componentName = 'mj-cover';

  static allowedAttributes = {
    ...{ 'background-color': 'color', 'background-url': 'string', 'overlay-color': 'color' },
    ...{ border: 'string', 'border-radius': 'string', height: 'unit(px)' },
    ...{ padding: 'unit(px,%){1,4}', 'inner-padding': 'unit(px,%){1,4}' },
    ...{ align: 'enum(left,right,center)', 'container-background-color': 'color' },
    direction: 'enum(ltr,rtl)',
  };

  static defaultAttributes = { padding: '0', 'inner-padding': '0', direction: 'ltr' };

  /** So the sections know how much room they have, also in Outlook. */
  getChildContext() {
    const [left, right] = (['left', 'right'] as const).map(
      (side) =>
        this.getShorthandAttrValue('inner-padding', side) + this.getShorthandBorderValue(side),
    ) as [number, number];
    const width = parseInt(this.context.containerWidth, 10) - left - right;
    return { ...this.context, containerWidth: `${width}px`, gap: undefined };
  }

  render() {
    const get = (name: string) => this.getAttribute(name);
    const url = get('background-url');
    const round = { 'border-radius': get('border-radius') };
    const table = this.htmlAttributes({
      ...{ role: 'presentation', border: '0', cellpadding: '0', cellspacing: '0', width: '100%' },
      style: { width: '100%', 'border-collapse': 'separate' },
    });
    const behind = this.htmlAttributes({
      bgcolor: get('background-color'),
      style: {
        'background-color': get('background-color'),
        ...(url && {
          'background-image': `url(${url})`,
          ...{ 'background-position': 'center', 'background-size': 'cover' },
        }),
        ...{ border: get('border'), ...round },
      },
    });
    // The height of a cell is without its padding.
    const [top, bottom] = (['top', 'bottom'] as const).map((side) =>
      this.getShorthandAttrValue('inner-padding', side),
    ) as [number, number];
    const over = this.htmlAttributes({
      height: Math.max(1, parseInt(get('height') ?? '0', 10) - top - bottom),
      valign: 'middle',
      style: {
        ...{ direction: get('direction'), padding: get('inner-padding') },
        ...{ 'background-color': url && get('overlay-color'), ...round },
      },
    });
    // A column gets wider on a phone, and then a cover in it has to do that too.
    const { containerWidth } = this.getChildContext();
    const inside = this.renderChildren(this.props.children).replaceAll(
      `margin:0px auto;max-width:${containerWidth};`,
      'margin:0px auto;',
    );
    return `<table${table}><tr><td${behind}><table${table}><tr><td${over}>${inside}</td></tr></table></td></tr></table>`;
  }
}

export function drawCover(
  { picture, overlay = standardOverlay, blocks, style, align }: Cover,
  { background, padding, height, borderRadius, border }: Final,
  groups: Group[],
  { safe, rightToLeft, media, rows }: Tools,
  attributes: Record<string, string>,
): Node {
  const found = media.pictures.get(picture ?? '');
  const [red, green, blue] = [1, 3, 5].map((at) =>
    parseInt(sure(background).slice(at, at + 2), 16),
  );
  return {
    tagName: 'mj-cover',
    attributes: {
      ...only({
        direction: rightToLeft && 'rtl',
        'background-color': background,
        ...(found && {
          'background-url': safe(media.publicUrl + found.path),
          'overlay-color': `rgba(${red},${green},${blue},${overlay / 100})`,
        }),
        'inner-padding': writeSides(sure(padding), rightToLeft),
        height: px(height ?? 0),
        border: border && writeBorder(border),
        'border-radius': borderRadius ? px(borderRadius) : undefined,
      }),
      ...attributes,
    },
    children: rows(blocks, [...groups, { kind: 'cover', style, align }]),
  };
}
