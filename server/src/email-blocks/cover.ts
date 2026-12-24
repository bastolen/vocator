import { standardOverlay, type Cover, type Part } from '../email-content.ts'
import {
  breaks,
  goodLink,
  only,
  px,
  write,
  writeBorder,
  writeCss,
  writeSides,
  type Node,
  type Put,
  type PutLink,
  type Tools,
} from '../email-render.ts'
import { resolve, type Final, type Group } from '../email-style.ts'

const table = 'role="presentation" border="0" cellpadding="0" cellspacing="0"'

/**
 * A heading, a text and a button on a picture. The colour under the picture is also the one over
 * it. So the text is readable in Outlook on Windows, which does not show a picture behind text, and
 * for people who do not load pictures. This is not `mj-hero`, because that only fits outside
 * columns and Outlook would show its picture without the colour over it.
 */
export function drawCover(
  block: Cover,
  final: Final,
  groups: Group[],
  { put, safe, rightToLeft, theme, email, media }: Tools,
  attributes: Record<string, string>,
): Node {
  const { picture, overlay = standardOverlay, level } = block
  const { color, align, fontSize, lineHeight, borderRadius, border } = final
  const background = final.background!
  const padding = final.padding!
  const found = media.pictures.get(picture ?? '')
  const [start, end] = rightToLeft ? ['right', 'left'] : ['left', 'right']
  const side = { start, end, center: 'center' }[align]
  const round = borderRadius ? { 'border-radius': px(borderRadius) } : {}

  // What is in it follows the cover, as in a column.
  const inside: Group[] = [...groups, { kind: 'column', style: { color, align } }]
  const words = (parts: Part[]) => breaks(write(parts, put, safe))
  const typed = ({ font, fontSize, lineHeight, letterSpacing, ...look }: Final) =>
    writeCss({
      ...{ 'font-family': font, 'font-size': px(fontSize) },
      'line-height': px(Math.round(fontSize * lineHeight)),
      'font-weight': look.bold ? '700' : '400',
      ...(letterSpacing !== undefined && { 'letter-spacing': px(letterSpacing) }),
      ...(look.italic && { 'font-style': 'italic' }),
      ...(look.underline && { 'text-decoration': 'underline' }),
      ...(look.uppercase && { 'text-transform': 'uppercase' }),
    })

  const parts: string[] = []
  const above = () => (parts.length ? 'padding-top:16px;' : '')
  /** Every part has a row, because Outlook on Windows only takes space from a cell. */
  const add = (html: string) =>
    parts.push(`<tr><td align="${side}" style="${above()}color:${color}">${html}</td></tr>`)

  const heading = words(block.heading)
  if (heading) {
    const look = resolve(theme, email, inside, { type: 'heading', level })
    add(`<h${level} style="margin:0;color:${color};${typed(look)}">${heading}</h${level}>`)
  }
  const text = words(block.text)
  if (text)
    add(
      `<p style="margin:0;color:${color};${typed({ ...final, fontSize, lineHeight })}">${text}</p>`,
    )
  const button = words(block.button)
  if (button) {
    const look = resolve(theme, email, inside, { type: 'button' })
    const link = goodLink(block)
    const room = writeSides(look.innerPadding!, rightToLeft)
    const corners = `border-radius:${px(look.borderRadius!)};`
    const style = `display:inline-block;padding:${room};color:${background};${corners}${typed(look)}text-decoration:none`
    // The colours of the cover the other way around, so they are as easy to tell apart.
    const cell = `align="center" bgcolor="${color}" style="background-color:${color};${corners}mso-padding-alt:${room}"`
    const inner = link
      ? `<a href="${safe(link)}" target="_blank" style="${style}">${button}</a>`
      : `<span style="${style}">${button}</span>`
    add(
      `<table ${table} style="border-collapse:separate"><tr><td ${cell}>${inner}</td></tr></table>`,
    )
  }

  const [red, green, blue] = [1, 3, 5].map((at) => parseInt(background.slice(at, at + 2), 16))
  const behind = writeCss(
    only({
      'background-color': background,
      ...(found && {
        'background-image': `url(${safe(media.publicUrl + found.path)})`,
        ...{ 'background-position': 'center', 'background-size': 'cover' },
      }),
      ...round,
      ...(border && { border: writeBorder(border) }),
    }),
  )
  const over = writeCss(
    only({
      padding: writeSides(padding, rightToLeft),
      ...(found && { 'background-color': `rgba(${red},${green},${blue},${overlay / 100})` }),
      ...round,
    }),
  )
  // The height of a cell is without its padding.
  const height = Math.max(1, (final.height ?? 0) - padding.top - padding.bottom)
  const direction = rightToLeft ? ' dir="rtl"' : ''
  const content = `<table ${table}${direction} width="100%">${parts.join('')}</table>`
  return {
    tagName: 'mj-text',
    attributes: { padding: '0', color, 'font-family': final.font, ...attributes },
    content: `<table ${table} width="100%" style="width:100%;border-collapse:separate"><tr><td bgcolor="${background}" style="${behind}"><table ${table} width="100%" style="width:100%;border-collapse:separate"><tr><td height="${height}" valign="middle" style="${over}">${parts.length ? content : ''}</td></tr></table></td></tr></table>`,
  }
}

export function plainCover({ heading, text, button, link }: Cover, put: Put, putLink: PutLink) {
  const words = write(button, put)
  const address = words && putLink(goodLink({ link }) ?? '')
  return [write(heading, put), write(text, put), [words, address].filter(Boolean).join(': ')]
    .filter(Boolean)
    .join('\n\n')
}
