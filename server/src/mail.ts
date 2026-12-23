import type { Email } from '@vocator/emails'
import nodemailer from 'nodemailer'

export type SendMail = (mail: Email & { to: string }) => Promise<unknown>

/** Sends Vocator's own emails, such as invitations. Without an SMTP server there is no sender. */
export function createMailer(smtpUrl?: string, from?: string): SendMail | undefined {
  if (!smtpUrl) return
  if (!from) throw new Error('Set MAIL_FROM to the address that Vocator sends its emails from.')
  const transport = nodemailer.createTransport(smtpUrl)
  return (mail) => transport.sendMail({ from, ...mail })
}
