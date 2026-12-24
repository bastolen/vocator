import { useMemo, type CSSProperties } from 'react'
import type { Block, EmailStyle } from '../../../server/src/email-content.ts'
import {
  resolveEmail,
  type Final,
  type FinalBorder,
  type Group,
  type Theme,
} from '../../../server/src/email-style.ts'
import { find, isColumns, pathTo, type Step } from './blocks.ts'

/** How the editor shows an email. The values are the same as in email-render.ts. */

export type Look = Theme

/** The columns around a block or a column, from the outside to the inside. */
export const groupsOf = (blocks: Block[], step: Step): Group[] =>
  pathTo(blocks, step)
    .slice(0, -1)
    .map(({ id, column }) => {
      const block = find(blocks, id)!.block
      if (column === undefined || !isColumns(block)) return { kind: 'columns', style: block.style }
      return { kind: 'column', style: block.columns[column]?.style }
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
