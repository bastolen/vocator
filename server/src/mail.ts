import type { Email } from '@vocator/emails'
import nodemailer from 'nodemailer'

export type SendMail = (mail: Email & { to: string }) => Promise<unknown>

/** Sends Vocator's own emails, such as invitations. Without an SMTP server there is no sender. */
export function createMailer(smtpUrl?: string, from?: string): SendMail | undefined {
  if (!smtpUrl) return
  if (!from) throw new Error('Set MAIL_FROM to the address that Vocator sends its emails from.')
  const { protocol, hostname, search } = parse(smtpUrl)
  if (!['smtp:', 'smtps:'].includes(protocol)) {
    throw new Error('SMTP_URL has to start with smtp:// or smtps://')
  }
  // Nodemailer reads settings from there, also ones that switch the encryption off.
  if (search) {
    throw new Error(
      'SMTP_URL cannot have settings after a question mark. Write a ? in the password as %3F.',
    )
  }
  // These emails have links to log in with, so nobody on the way may read them. smtps:// is
  // encrypted from the start. With smtp://, the mail server has to switch to it first.
  const local = isThisComputer(hostname)
  const transport = nodemailer.createTransport({
    url: smtpUrl,
    requireTLS: !local,
    ignoreTLS: local,
  })
  return (mail) => transport.sendMail({ from, ...mail })
}

function parse(smtpUrl: string) {
  // The address can have a password in it, so an error does not repeat it.
  if (!URL.canParse(smtpUrl)) throw new Error('SMTP_URL is not an address of a mail server.')
  return new URL(smtpUrl)
}

const isThisComputer = (host: string) =>
  host === 'localhost' || host === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(host)
