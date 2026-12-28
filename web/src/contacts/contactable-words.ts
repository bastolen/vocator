const en = {
  emails: 'Emails',
  getsAll: 'Gets all emails',
  unsubscribed: 'Unsubscribed',
  unsubscribedText: 'Gets service emails, but no marketing.',
  blocked: 'Do not contact',
  blockedText: 'Gets no email at all.',
  since: (day: string) => `Since ${day}`,
  /** With the name of the email that had the link. */
  sinceWith: (day: string, email: string) => `Since ${day}, with the email ${email}`,
  reason: 'Reason',
  reasonOptional: 'Reason (optional)',
  reasonEmpty: 'Fill in a reason.',
  actions: {
    unsubscribed: 'Unsubscribe',
    subscribed: 'Subscribe again',
    blocked: 'Do not contact',
    unblocked: 'Allow contact again',
  },
  questions: {
    unsubscribed: (name: string) => `Unsubscribe ${name}?`,
    subscribed: (name: string) => `Subscribe ${name} again?`,
    blocked: (name: string) => `Stop all emails to ${name}?`,
    unblocked: (name: string) => `Allow contact with ${name} again?`,
  },
  details: {
    unsubscribed: 'They then get no marketing emails, only service emails.',
    subscribed: 'Only do this when they asked for it themselves. They then get marketing emails again.',
    blocked: 'They then get nothing at all, also no service emails.',
    unblocked: 'They then get service emails again, and marketing emails unless they unsubscribed.',
  },
  reasonHints: {
    unsubscribed: 'Such as "asked for it by phone". It is in the timeline.',
    subscribed: 'Such as "asked for it by phone". It is in the timeline.',
    blocked: 'Such as "legal case". It is in the timeline.',
    unblocked: 'It is in the timeline.',
  },
  deleteText:
    'This person unsubscribed or is on do not contact. Vocator forgets that too, so they can get emails again when someone adds or imports them later.',
}

const nl: typeof en = {
  emails: 'E-mails',
  getsAll: 'Krijgt alle e-mails',
  unsubscribed: 'Uitgeschreven',
  unsubscribedText: 'Krijgt servicemails, maar geen marketing.',
  blocked: 'Niet contacteren',
  blockedText: 'Krijgt helemaal geen e-mail.',
  since: (day) => `Sinds ${day}`,
  sinceWith: (day, email) => `Sinds ${day}, met de e-mail ${email}`,
  reason: 'Reden',
  reasonOptional: 'Reden (niet verplicht)',
  reasonEmpty: 'Vul een reden in.',
  actions: {
    unsubscribed: 'Uitschrijven',
    subscribed: 'Weer inschrijven',
    blocked: 'Niet contacteren',
    unblocked: 'Contact weer toestaan',
  },
  questions: {
    unsubscribed: (name) => `${name} uitschrijven?`,
    subscribed: (name) => `${name} weer inschrijven?`,
    blocked: (name) => `Alle e-mails naar ${name} stoppen?`,
    unblocked: (name) => `Contact met ${name} weer toestaan?`,
  },
  details: {
    unsubscribed: 'Deze persoon krijgt dan geen marketingmails meer, alleen servicemails.',
    subscribed:
      'Doe dit alleen als deze persoon er zelf om vroeg. Dan komen er weer marketingmails.',
    blocked: 'Deze persoon krijgt dan helemaal niets meer, ook geen servicemails.',
    unblocked:
      'Deze persoon krijgt dan weer servicemails, en ook marketingmails als die niet is uitgeschreven.',
  },
  reasonHints: {
    unsubscribed: 'Zoals "vroeg erom via de telefoon". Dit staat in de tijdlijn.',
    subscribed: 'Zoals "vroeg erom via de telefoon". Dit staat in de tijdlijn.',
    blocked: 'Zoals "rechtszaak". Dit staat in de tijdlijn.',
    unblocked: 'Dit staat in de tijdlijn.',
  },
  deleteText:
    'Deze persoon is uitgeschreven of staat op niet contacteren. Vocator vergeet dat ook, dus er kunnen weer e-mails komen als iemand deze persoon later toevoegt of importeert.',
}

export const contactableWords = { en, nl }

/** The columns of a file, and what rules can be about. */
export const stopWords = {
  en: {
    unsubscribed: 'Unsubscribed',
    unsubscribedReason: 'Reason for unsubscribing',
    blocked: 'Do not contact',
    blockedReason: 'Reason for do not contact',
  },
  nl: {
    unsubscribed: 'Uitgeschreven',
    unsubscribedReason: 'Reden van uitschrijven',
    blocked: 'Niet contacteren',
    blockedReason: 'Reden van niet contacteren',
  },
}
