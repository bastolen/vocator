/** The emails that Vocator itself sends. The ones of a campaign have nothing to do with these. */
import { render, toPlainText } from 'react-email'
import header from './header.png?inline'
import { Layout, type LayoutProps } from './layout.tsx'
import { words } from './words.ts'

export interface Email {
  subject: string
  html: string
  text: string
  attachments: { filename: string; path: string; cid: string }[]
}

/** The emails in the language that the browser asks for in its `Accept-Language` header. */
export function emails(acceptLanguage?: string | null) {
  const wanted = acceptLanguage?.split(/[-,;]/)[0]?.toLowerCase() ?? ''
  const language = wanted in words ? wanted : 'en'
  const text = words[language]!

  const make = async (
    subject: string,
    props: Omit<LayoutProps, 'language' | 'words'>,
  ): Promise<Email> => {
    const html = await render(<Layout language={language} words={text} {...props} />)
    return {
      subject,
      html,
      // Without the second copy of the link.
      text: toPlainText(html, { selectors: [{ selector: '.line', format: 'skip' }] }),
      // Part of the email itself, so it also shows when Vocator is not open to everyone.
      attachments: [{ filename: 'vocator.png', path: header, cid: 'header' }],
    }
  }

  return {
    /** For a new password, also when an administrator sends the link. */
    newPassword({ name, link, hours }: { name: string; link: string; hours: number }) {
      const { subject, text: body, ...rest } = text.password
      const paragraphs = [text.hello(name), body(hours)]
      return make(subject, { ...rest, preview: body(hours), paragraphs, link })
    },

    /** `from` is who invited them. */
    invitation(invited: { name: string; link: string; from: string; organisation?: string }) {
      const { name, link, from, organisation } = invited
      const { subject, text: body, next, ...rest } = text.invitation
      const who = body(from, organisation)
      return make(subject(from), {
        ...rest,
        preview: who,
        paragraphs: [text.hello(name), who, next],
        link,
      })
    },
  }
}
