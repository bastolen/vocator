import { useWords } from '@vocator/ui-kit'
import { createContext, useContext, useMemo } from 'react'
import type { Content } from '../../../server/src/email-content.ts'
import { resolveEmail, resolvePage } from '../../../server/src/email-style.ts'
import type { Look } from './look.ts'

/**
 * Whether the editor shows a landing page. It has the same blocks as an email, but no personal
 * fields, and a few options and words of its own.
 */
export const InPageContext = createContext(false)
export const useInPage = () => useContext(InPageContext)

/**
 * Whether the blocks that only a page can have are there too, such as a menu. In a pattern they
 * are: it can then be on pages, and not in emails.
 */
export const PageBlocksContext = createContext(false)
export function usePageBlocks() {
  const inPattern = useContext(PageBlocksContext)
  return useInPage() || inPattern
}

/** Words for the editor. Those that say something about emails have others for a page. */
export function useEditorWords<W extends { inPage: object }>(all: { en: W; nl: W }): W {
  const text = useWords(all)
  return useInPage() ? { ...text, ...text.inPage } : text
}

/** The email or the page around its blocks. */
export function useEmailLook(look: Look, email: Pick<Content, 'blocks' | 'style'>) {
  const inPage = useInPage()
  const { blocks, style } = email
  return useMemo(
    () => (inPage ? resolvePage(look, { blocks, style }) : resolveEmail(look, style)),
    [look, blocks, style, inPage],
  )
}
