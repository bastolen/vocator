import { emails, type SecurityEvent } from '@vocator/emails'
import type { SendMail } from './mail.ts'

interface Options {
  publicUrl: string
  sendMail?: SendMail
}

interface About {
  to: { name: string; email: string }
  /** What the browser asks for in its `Accept-Language` header. */
  language?: string | null
  address?: string
}

/**
 * Tells someone that something about signing in to their account changed, so they notice it when it
 * was not them. Nothing waits for the mail server, and a change does not fail with it.
 */
export function createNotify({ publicUrl, sendMail }: Options) {
  return ({ to, language, address }: About, event: SecurityEvent) => {
    if (!sendMail) return
    emails(language)
      .security({ name: to.name, event, address, link: `${publicUrl}/auth/settings/security` })
      .then((mail) => sendMail({ to: to.email, ...mail }))
      .catch((error) => console.error('Could not send a security email.', error))
  }
}

export type Notify = ReturnType<typeof createNotify>
