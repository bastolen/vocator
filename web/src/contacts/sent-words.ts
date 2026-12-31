import type { BounceReason } from '@vocator/plugin-kit/server';
import { plural } from '@vocator/ui-kit';

import type { SendProblem, SentStatus } from '../../../server/src/sending.ts';

const en = {
  sendEmail: 'Send email',
  sendTo: (name: string) => `Send an email to ${name}`,
  sendNow: 'Send now',
  email: 'Email',
  emailHint: 'Emails with a published version. The newest version is sent.',
  version: (number: string) => `Version ${number}`,
  subject: 'Subject',
  previewFor: (name: string) => `Preview for ${name}`,
  previewOf: (name: string) => `The email ${name}`,
  hides: '•••• stands for a sensitive field that you cannot see. The contact gets the real value.',
  noAddress: 'This contact has no email address yet. Add one first.',
  cannotEmail: 'Vocator cannot send email yet. Someone has to choose a mail service first.',
  toSettings: 'Email settings',
  nothingPublished: 'No email is published yet',
  nothingPublishedText: 'Publish an email first. You can then send it from here.',

  /** What someone reads right after they pressed Send. */
  results: {
    sent: (name) => `The email to ${name} is sent`,
    waiting: (name) => `The email to ${name} is not sent yet. Vocator tries again.`,
    sending: (name) => `The email to ${name} is being sent`,
    failed: (name) => `The email to ${name} is not sent`,
    held: (name) => `The email to ${name} is held back. The timeline says why.`,
    unclear: (name) => `It is not clear whether the email to ${name} is sent`,
  } satisfies Results as Results,

  // In the timeline
  events: {
    sent: (email) => `Email ${email} sent`,
    waiting: (email) => `Email ${email} not sent yet`,
    failed: (email) => `Email ${email} not sent`,
    held: (email) => `Email ${email} held back`,
    unclear: (email) => `Not clear whether email ${email} is sent`,
  } satisfies Events as Events,
  arrived: (when: string) => `Arrived at ${when}`,
  arrivedOn: (when: string) => `Arrived on ${when}`,
  opened: (email: string) => `Email ${email} opened`,
  reportedBy: (service: string) => `Reported by ${service}`,
  clicked: (email: string) => `Clicked a link in email ${email}`,
  /** In front of the address. */
  openedAddress: 'Opened',
  checked: (email: string) => `Links in email ${email} checked automatically`,
  checkedText: (count: number, shown: string) =>
    plural('en', count, {
      one: '1 click of a program, such as a virus scanner. It does not count.',
      other: `${shown} clicks of a program, such as a virus scanner. They do not count.`,
    }),
  /** For a step of a campaign, where the name of the email is above it. */
  states: {
    sent: 'Sent',
    failed: 'Not sent',
    held: 'Held back',
    unclear: 'Not clear whether it is sent',
  } as Record<'sent' | 'failed' | 'held' | 'unclear', string>,
  bounced: (email: string) => `Email ${email} did not arrive`,
  spam: (email: string) => `Marked email ${email} as spam`,
  bounceReasons: {
    'no-mailbox': 'This address does not exist.',
    'no-domain': 'Nothing after the @ of this address takes email.',
    full: 'The mailbox is full.',
    suppressed: 'The mail service does not send to this address any more.',
    content: 'The inbox did not want this email.',
    'too-large': 'The email is too large for this inbox.',
    refused: 'The inbox refused it.',
    unknown: 'The mail service gave no reason that Vocator knows.',
  } satisfies BounceReasons as BounceReasons,
  showAnswer: 'Show the answer',
  hideAnswer: 'Hide the answer',
  triesAgain: 'Vocator tries again.',
  notAgain: 'Vocator does not send it again by itself, so nobody gets it twice.',
  view: 'View email',
  viewOf: (email: string, when: string) => `View email ${email} of ${when}`,

  problems: {
    offline: 'The mail service did not answer.',
    unreachable: 'The mail server could not be reached.',
    timeout: 'The mail service did not answer in time.',
    tls: 'There was no safe connection with the mail server.',
    limit: 'The mail service takes no more emails for now.',
    key: 'The mail service does not know the key.',
    login: 'The mail server did not accept the name and password.',
    access: 'The key may not send this email.',
    sender: 'The mail service does not send from this sender.',
    recipient: 'The mail service does not send to this address.',
    address: 'The mail server did not accept the address.',
    refused: 'The mail service refused it.',
    'no-service': 'Vocator has no mail service to send with.',
    'no-address': 'The contact had no email address.',
    'no-email': 'The email was deleted before it was sent.',
    'no-entry': 'The entry of the form was deleted before the email was sent.',
    broken: 'Vocator could not make the email. The log on the server says more.',
    unsubscribed: 'This person unsubscribed.',
    blocked: 'This person is on do not contact.',
    bounced: 'Emails do not arrive at this address.',
    enough: 'This person already got the most marketing emails for now.',
    'test-mode': 'Not sent, because test mode is on.',
  } satisfies Problems as Problems,
};

type Results = Record<SentStatus, (name: string) => string>;
type Events = Record<Exclude<SentStatus, 'sending'>, (email: string) => string>;
type BounceReasons = Record<BounceReason, string>;
type Problems = Record<SendProblem, string>;

const nl: typeof en = {
  sendEmail: 'E-mail versturen',
  sendTo: (name) => `E-mail versturen naar ${name}`,
  sendNow: 'Nu versturen',
  email: 'E-mail',
  emailHint: 'E-mails met een gepubliceerde versie. De nieuwste versie wordt verstuurd.',
  version: (number) => `Versie ${number}`,
  subject: 'Onderwerp',
  previewFor: (name) => `Voorbeeld voor ${name}`,
  previewOf: (name) => `De e-mail ${name}`,
  hides:
    '•••• staat voor een gevoelig veld dat je niet kunt zien. Het contact krijgt de echte waarde.',
  noAddress: 'Dit contact heeft nog geen e-mailadres. Voeg dat eerst toe.',
  cannotEmail: 'Vocator kan nog geen e-mail versturen. Iemand moet eerst een maildienst kiezen.',
  toSettings: 'E-mailinstellingen',
  nothingPublished: 'Er is nog geen e-mail gepubliceerd',
  nothingPublishedText: 'Publiceer eerst een e-mail. Daarna kun je die hier versturen.',

  results: {
    sent: (name) => `De e-mail naar ${name} is verstuurd`,
    waiting: (name) =>
      `De e-mail naar ${name} is nog niet verstuurd. Vocator probeert het opnieuw.`,
    sending: (name) => `De e-mail naar ${name} wordt verstuurd`,
    failed: (name) => `De e-mail naar ${name} is niet verstuurd`,
    held: (name) => `De e-mail naar ${name} is tegengehouden. In de tijdlijn staat waarom.`,
    unclear: (name) => `Het is niet duidelijk of de e-mail naar ${name} is verstuurd`,
  },

  events: {
    sent: (email) => `E-mail ${email} verstuurd`,
    waiting: (email) => `E-mail ${email} nog niet verstuurd`,
    failed: (email) => `E-mail ${email} niet verstuurd`,
    held: (email) => `E-mail ${email} tegengehouden`,
    unclear: (email) => `Niet duidelijk of e-mail ${email} is verstuurd`,
  },
  arrived: (when) => `Aangekomen om ${when}`,
  arrivedOn: (when) => `Aangekomen op ${when}`,
  opened: (email) => `E-mail ${email} geopend`,
  reportedBy: (service) => `Gemeld door ${service}`,
  clicked: (email) => `Op een link in e-mail ${email} geklikt`,
  openedAddress: 'Geopend:',
  checked: (email) => `Links in e-mail ${email} automatisch gecontroleerd`,
  checkedText: (count, shown) =>
    plural('nl', count, {
      one: '1 klik van een programma, zoals een virusscanner. Die telt niet mee.',
      other: `${shown} klikken van een programma, zoals een virusscanner. Die tellen niet mee.`,
    }),
  states: {
    sent: 'Verstuurd',
    failed: 'Niet verstuurd',
    held: 'Tegengehouden',
    unclear: 'Niet duidelijk of die is verstuurd',
  },
  bounced: (email) => `E-mail ${email} is niet aangekomen`,
  spam: (email) => `E-mail ${email} als spam gemarkeerd`,
  bounceReasons: {
    'no-mailbox': 'Dit adres bestaat niet.',
    'no-domain': 'Wat na de @ van dit adres staat, ontvangt geen e-mail.',
    full: 'De mailbox is vol.',
    suppressed: 'De maildienst verstuurt niet meer naar dit adres.',
    content: 'De inbox wilde deze e-mail niet.',
    'too-large': 'De e-mail is te groot voor deze inbox.',
    refused: 'De inbox weigerde hem.',
    unknown: 'De maildienst gaf geen reden die Vocator kent.',
  },
  showAnswer: 'Antwoord tonen',
  hideAnswer: 'Antwoord verbergen',
  triesAgain: 'Vocator probeert het opnieuw.',
  notAgain: 'Vocator verstuurt hem niet vanzelf opnieuw, zodat niemand hem twee keer krijgt.',
  view: 'E-mail bekijken',
  viewOf: (email, when) => `E-mail ${email} van ${when} bekijken`,

  problems: {
    offline: 'De maildienst antwoordde niet.',
    unreachable: 'De mailserver was niet bereikbaar.',
    timeout: 'De maildienst antwoordde niet op tijd.',
    tls: 'Er was geen veilige verbinding met de mailserver.',
    limit: 'De maildienst neemt nu geen e-mails meer aan.',
    key: 'De maildienst kent de sleutel niet.',
    login: 'De mailserver accepteerde de naam en het wachtwoord niet.',
    access: 'De sleutel mag deze e-mail niet versturen.',
    sender: 'De maildienst verstuurt niet vanaf deze afzender.',
    recipient: 'De maildienst verstuurt niet naar dit adres.',
    address: 'De mailserver accepteerde het adres niet.',
    refused: 'De maildienst weigerde hem.',
    'no-service': 'Vocator heeft geen maildienst om mee te versturen.',
    'no-address': 'Het contact had geen e-mailadres.',
    'no-email': 'De e-mail is verwijderd voordat hij was verstuurd.',
    'no-entry': 'De inzending van het formulier is verwijderd voordat de e-mail was verstuurd.',
    broken: 'Vocator kon de e-mail niet maken. Het logboek op de server zegt meer.',
    unsubscribed: 'Deze persoon heeft zich uitgeschreven.',
    blocked: 'Deze persoon staat op niet contacteren.',
    bounced: 'E-mails komen niet aan op dit adres.',
    enough: 'Deze persoon kreeg voorlopig al het maximale aantal marketingmails.',
    'test-mode': 'Niet verstuurd, omdat de testmodus aan staat.',
  },
};

export const sentWords = { en, nl };
