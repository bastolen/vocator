import { useMemo, type CSSProperties } from 'react'
import type { Block, Content, EmailStyle } from '../../../server/src/email-content.ts'
import { scopeCss, type Home } from '../../../server/src/email-css.ts'
import {
  resolveEmail,
  type Final,
  type FinalBorder,
  type Group,
  type Style,
  type Theme,
} from '../../../server/src/email-style.ts'
import { find, inOrder, isColumns, isGroup, pathTo, type Step } from './blocks.ts'

/** How the editor shows an email. The values are the same as in email-render.ts. */

export type Look = Theme

/** The groups around a block or a column, from the outside to the inside. */
export const groupsOf = (blocks: Block[], step: Step): Group[] =>
  pathTo(blocks, step)
    .slice(0, -1)
    .map(({ id, column }) => {
      const block = find(blocks, id)!.block
      const kind = isGroup(block) ? 'section' : column === undefined ? 'columns' : 'column'
      const style =
        column !== undefined && isColumns(block) ? block.columns[column]?.style : block.style
      return { kind, style }
    })

/** Changes a style. What nobody chose is not kept. */
export function mergeStyle<Any extends object>(
  style: Any | undefined,
  change: Partial<Any>,
): Any | undefined {
  const all = Object.entries({ ...style, ...change }).filter(([, value]) => value !== undefined)
  return all.length ? (Object.fromEntries(all) as Any) : undefined
}

const line = (border?: FinalBorder) =>
  border?.width ? `${border.width}px ${border.style} ${border.color}` : undefined

const space = (sides?: Final['padding']): CSSProperties | undefined =>
  sides && {
    paddingBlock: `${sides.top}px ${sides.bottom}px`,
    paddingInline: `${sides.start}px ${sides.end}px`,
  }

/** The box around something. */
export const boxCss = ({
  background,
  border,
  borderRadius,
  padding,
}: Partial<Pick<Final, 'background' | 'border' | 'borderRadius' | 'padding'>>): CSSProperties => ({
  background,
  border: line(border),
  borderRadius,
  ...space(padding),
})

/** The text in a block. Its links take `--link`. */
export const textCss = (final: Final) =>
  ({
    '--link': final.linkColor ?? 'inherit',
    color: final.color,
    fontFamily: final.font,
    fontSize: final.fontSize,
    lineHeight: `${Math.round(final.fontSize * final.lineHeight)}px`,
    letterSpacing: final.letterSpacing,
    fontWeight: final.bold ? 700 : 400,
    fontStyle: final.italic ? 'italic' : undefined,
    textDecoration: final.underline ? 'underline' : undefined,
    textTransform: final.uppercase ? 'uppercase' : undefined,
    textAlign: final.align,
  }) as CSSProperties

/** The email around its blocks. */
export function useEmailLook(look: Look, style?: EmailStyle) {
  return useMemo(() => resolveEmail(look, style), [look, style])
}

const homes: Home[] = [
  { props: /^(color|font|letter-spacing|line-height|text-)/, ways: [['button', ' > *']] },
]

/** The class of a block, a column or the email on the canvas. */
const nameOf = (id: string, column?: number) =>
  `v-c-${id}${column === undefined ? '' : `-${column}`}`

export const classesOf = (kind: string, id: string, style?: Style, column?: number) =>
  [nameOf(id, column), `v-${kind}`, ...(style?.classes ?? [])].join(' ')

/** `position` could put something over the screens of Vocator, outside the email. */
const stay = (css: string) => css.replace(/(?<=[{;] )(position|z-index): [^;]*;/g, '')

/**
 * The CSS of the email and its blocks. It reaches what is in the email, and nothing that
 * belongs to the editor. What has a mistake in it is left out, as in the email itself.
 */
export function canvasCss({ blocks, style }: Pick<Content, 'blocks' | 'style'>) {
  const own = { weight: 3, homes }
  const parts: string[] = []
  const add = (css: string | undefined, name: string, kind: string, weight = own.weight) => {
    if (!css?.trim()) return
    const { inline, head } = scopeCss(css, name, { ...own, weight, kind })
    parts.push(inline, head)
  }
  add(style?.css, 'v-email', 'email', 2)
  for (const block of inOrder(blocks)) {
    add(block.style?.css, nameOf(block.id), block.type)
    if (!isColumns(block)) continue
    block.columns.forEach(({ style }, index) => add(style?.css, nameOf(block.id, index), 'column'))
  }
  // In a scope, the email itself has another name.
  const css = stay(parts.filter(Boolean).join('\n')).replace(/\.v-email(?![\w-])/g, ':scope')
  return css && `@scope (.v-email) to (.v-tools) {\n${css}\n}`
}
