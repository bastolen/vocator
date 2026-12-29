import type { BounceReason } from '@vocator/plugin-kit/server';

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
    subscribed:
      'Only do this when they asked for it themselves. They then get marketing emails again.',
    blocked: 'They then get nothing at all, also no service emails.',
    unblocked: 'They then get service emails again, and marketing emails unless they unsubscribed.',
  },
  reasonHints: {
    unsubscribed: 'Such as "asked for it by phone". It is in the timeline.',
    subscribed: 'Such as "asked for it by phone". It is in the timeline.',
    blocked: 'Such as "legal case". It is in the timeline.',
    unblocked: 'It is in the timeline.',
  },
  bouncedText: 'Gets no email, because nothing arrives at this address.',
  causes: {
    bounce: 'Emails do not arrive at this address',
    spam: 'Marked as spam',
  },
  stopped: {
    'no-mailbox': 'Unsubscribed, because this address does not exist',
    'no-domain': 'Unsubscribed, because nothing after the @ takes email',
    full: 'Unsubscribed, because the mailbox stays full',
    suppressed: 'Unsubscribed, because the mail service does not send to this address any more',
    content: 'Unsubscribed, because this inbox keeps refusing emails',
    'too-large': 'Unsubscribed, because this inbox keeps refusing emails',
    refused: 'Unsubscribed, because this inbox keeps refusing emails',
    unknown: 'Unsubscribed, because emails do not arrive at this address',
  } satisfies Stopped as Stopped,
  stoppedText: 'Service emails stopped too. With another address, this person gets emails again.',
  stoppedBySpam: 'Unsubscribed, because this person marked an email as spam',
  stoppedBySpamText: 'They still get service emails.',
  deleteText:
    'This person unsubscribed or is on do not contact. Vocator forgets that too, so they can get emails again when someone adds or imports them later.',
};

type Stopped = Record<BounceReason, string>;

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
  bouncedText: 'Krijgt geen e-mail, omdat er niets aankomt op dit adres.',
  causes: {
    bounce: 'E-mails komen niet aan op dit adres',
    spam: 'Als spam gemarkeerd',
  },
  stopped: {
    'no-mailbox': 'Uitgeschreven, omdat dit adres niet bestaat',
    'no-domain': 'Uitgeschreven, omdat wat na de @ staat geen e-mail ontvangt',
    full: 'Uitgeschreven, omdat de mailbox vol blijft',
    suppressed: 'Uitgeschreven, omdat de maildienst niet meer naar dit adres verstuurt',
    content: 'Uitgeschreven, omdat deze inbox e-mails blijft weigeren',
    'too-large': 'Uitgeschreven, omdat deze inbox e-mails blijft weigeren',
    refused: 'Uitgeschreven, omdat deze inbox e-mails blijft weigeren',
    unknown: 'Uitgeschreven, omdat e-mails niet aankomen op dit adres',
  },
  stoppedText:
    'Ook servicemails zijn gestopt. Met een ander adres krijgt deze persoon weer e-mails.',
  stoppedBySpam: 'Uitgeschreven, omdat deze persoon een e-mail als spam markeerde',
  stoppedBySpamText: 'Servicemails komen nog wel.',
  deleteText:
    'Deze persoon is uitgeschreven of staat op niet contacteren. Vocator vergeet dat ook, dus er kunnen weer e-mails komen als iemand deze persoon later toevoegt of importeert.',
};

export const contactableWords = { en, nl };

/** The columns of a file, and what rules can be about. */
export const stopWords = {
  en: {
    unsubscribed: 'Unsubscribed',
    unsubscribedReason: 'Reason for unsubscribing',
    unsubscribedCause: 'Unsubscribed by Vocator',
    bounce: 'Emails do not arrive',
    spam: 'Marked as spam',
    blocked: 'Do not contact',
    blockedReason: 'Reason for do not contact',
  },
  nl: {
    unsubscribed: 'Uitgeschreven',
    unsubscribedReason: 'Reden van uitschrijven',
    unsubscribedCause: 'Uitgeschreven door Vocator',
    bounce: 'E-mails komen niet aan',
    spam: 'Als spam gemarkeerd',
    blocked: 'Niet contacteren',
    blockedReason: 'Reden van niet contacteren',
  },
};
