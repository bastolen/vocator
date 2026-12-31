import { plural } from '@vocator/ui-kit';

import type { SkipReason } from '../../../server/src/broadcast-people.ts';
import type { BroadcastStatus, CountedStatus } from '../../../server/src/broadcasts.ts';

const en = {
  send: 'Send',
  newBroadcast: 'New broadcast',
  newBroadcastText: 'Send this email to everyone in one or more segments.',
  publishFirst: 'Publish this email first',
  publishFirstText: 'You can send it as soon as it has a version.',
  noSegments: 'No segments yet',
  noSegmentsText: 'A broadcast goes to segments. Make one first.',
  toSegments: 'Segments',
  notAllowed:
    'Your role does not let you see segments and contacts, so you cannot send a broadcast.',

  // Who
  segments: 'Segments',
  segmentsHint: 'Someone in more of these segments gets one email.',
  segmentsNeeded: 'Choose at least one segment.',
  without: 'Segments to leave out',
  withoutHint: 'Who is in one of these does not get it.',
  none: 'None',
  inSegment: (count: number, shown: string, when: string) =>
    `${plural('en', count, { one: '1 person', other: `${shown} people` })}, updated ${when}`,
  neverUpdated: 'Not updated yet',
  isClosed: 'Its rules use a sensitive field, which you may not see.',
  again: 'Also send to people who already got this email',

  // When
  when: 'When',
  now: 'Now',
  later: 'Later',
  day: 'Day',
  time: 'Time',
  zone: (zone: string) => `In the time zone of this device: ${zone}.`,
  pastMoment: 'Choose a moment that is still to come.',
  laterText: 'It goes to who is in the segments at that moment.',
  inBackground: 'In the background',
  inBackgroundHint: 'The server sends it, and you can close this page.',
  inBrowserHint: 'This page sends it, so keep it open. When you close it, the broadcast pauses.',

  // How many
  getIt: (count: number, shown: string) =>
    plural('en', count, { one: '1 person gets it', other: `${shown} people get it` }),
  about: (shown: string) => `About ${shown} people get it`,
  estimate: 'Counting takes long here, so these numbers are estimates.',
  counting: 'Counting…',
  countAgain: 'Count again',
  countLater: 'These are the numbers of now.',
  skipped: 'Who does not get it',
  aboutNumber: (shown: string) => `about ${shown}`,
  reasons: {
    without: 'In a segment that you leave out',
    hidden: 'Contacts that your role does not let you see',
    'no-address': 'Without an email address',
    blocked: 'Do not contact',
    bounced: 'Emails do not arrive at their address',
    unsubscribed: 'Unsubscribed',
    got: 'Already got this email',
    limit: 'Got enough marketing emails for now',
    'test-mode': 'Not allowed in test mode',
  } satisfies Reasons as Reasons,

  // Asking
  sendQuestion: (count: number, shown: string) =>
    `Send to ${plural('en', count, { one: '1 person', other: `${shown} people` })}?`,
  aboutQuestion: (shown: string) => `Send to about ${shown} people?`,
  sendText: (version: string) => `They get version ${version}. What went out cannot be taken back.`,
  testText:
    'Test mode is on, so only allowed addresses get it. For the others, the timeline says that nothing was sent.',
  planQuestion: (when: string) => `Plan it for ${when}?`,
  planText: 'They get the newest version of that moment. You can still stop it until then.',
  plan: 'Plan',
  started: 'The broadcast is on its way',
  planned: (when: string) => `The broadcast is planned for ${when}`,

  // Broadcasts
  broadcasts: 'Broadcasts',
  noBroadcasts: 'No broadcasts yet',
  noBroadcastsText: 'You will see here what was sent, and what is planned.',
  to: (segments: string) => `To ${segments}`,
  leavingOut: (segments: string) => `without ${segments}`,
  hiddenSegment: 'a segment that you cannot see',
  statuses: {
    planned: 'Planned',
    sending: 'Sending',
    paused: 'Paused',
    sent: 'Sent',
    stopped: 'Stopped',
  } satisfies Statuses as Statuses,
  startsAt: (when: string) => `Starts on ${when}`,
  startsSoon: 'Starts in a moment',
  by: (when: string, who: string) => `${when}, by ${who}`,
  progress: 'Emails sent',
  counts: {
    sent: (shown) => `${shown} sent`,
    waiting: (shown) => `${shown} waiting`,
    sending: (shown) => `${shown} being sent`,
    failed: (shown) => `${shown} not sent`,
    held: (shown) => `${shown} held back`,
    test: (shown) => `${shown} held back by test mode`,
    unclear: (shown) => `${shown} not clear`,
  } satisfies Counts as Counts,
  notReached: (shown: string) => `${shown} not sent before it stopped`,
  limited: (shown: string) => `${shown} skipped by the frequency limit`,
  isTest: 'This broadcast is a test until its end, because it started in test mode.',
  nobody: 'Nobody in the segments could get it.',
  triesAgain: (when: string) => `The rest did not work for now. Vocator tries again at ${when}.`,
  keepOpen: 'Keep this page open. When you close it, the broadcast pauses.',
  otherPage: 'Someone sends it from a page in their browser.',
  leftPage: (name: string) => `The broadcast of ${name} is paused, because you left the page.`,
  pause: 'Pause',
  goOn: 'Continue',
  goOnHere: 'Continue in this browser',
  goOnBackground: 'Continue in the background',
  stop: 'Stop',
  stopQuestion: 'Stop this broadcast?',
  stopText: 'Who did not get it yet does not get it. You cannot continue it after this.',
  keepGoing: 'Keep it',
  /** Why it paused by itself, with the numbers. */
  tooMany: {
    bounces: (count: string, sent: string, part: string) =>
      `Vocator paused it, because ${count} of the ${sent} emails did not arrive (${part}).`,
    spam: (count: string, sent: string, part: string) =>
      `Vocator paused it, because ${count} of the ${sent} emails were marked as spam (${part}).`,
  },
  goOnQuestion: 'Continue this broadcast anyway?',
  goOnRisk:
    'When too many emails come back or are marked as spam, inboxes put your next emails in the spam folder, and your mail service can close your account. Look at who is in the segments first. Vocator does not pause this broadcast by itself again.',
  goOnAnyway: 'Continue anyway',
  whyPaused: {
    closed: 'The page that sent it was closed.',
    'test-mode':
      'Vocator paused it when test mode was turned off. When you continue it, it goes to real people.',
    'no-right': 'Who made it may not send emails any more. Continue it to send it yourself.',
  } as Record<string, string>,
};

type Reasons = Record<SkipReason, string>;
type Statuses = Record<BroadcastStatus, string>;
type Counts = Record<CountedStatus, (shown: string) => string>;

const nl: typeof en = {
  send: 'Versturen',
  newBroadcast: 'Nieuwe broadcast',
  newBroadcastText: 'Verstuur deze e-mail naar iedereen in een of meer segmenten.',
  publishFirst: 'Publiceer deze e-mail eerst',
  publishFirstText: 'Je kunt hem versturen zodra er een versie is.',
  noSegments: 'Nog geen segmenten',
  noSegmentsText: 'Een broadcast gaat naar segmenten. Maak er eerst een.',
  toSegments: 'Segmenten',
  notAllowed:
    'Met jouw rol kun je geen segmenten en contacten zien, dus je kunt geen broadcast versturen.',

  segments: 'Segmenten',
  segmentsHint: 'Wie in meer van deze segmenten zit, krijgt één e-mail.',
  segmentsNeeded: 'Kies minstens één segment.',
  without: 'Segmenten om over te slaan',
  withoutHint: 'Wie in een van deze segmenten zit, krijgt hem niet.',
  none: 'Geen',
  inSegment: (count, shown, when) =>
    `${plural('nl', count, { one: '1 persoon', other: `${shown} personen` })}, bijgewerkt ${when}`,
  neverUpdated: 'Nog niet bijgewerkt',
  isClosed: 'De regels gebruiken een gevoelig veld, dat je niet mag zien.',
  again: 'Ook versturen naar wie deze e-mail al kreeg',

  when: 'Wanneer',
  now: 'Nu',
  later: 'Later',
  day: 'Dag',
  time: 'Tijd',
  zone: (zone) => `In de tijdzone van dit apparaat: ${zone}.`,
  pastMoment: 'Kies een moment dat nog moet komen.',
  laterText: 'Hij gaat naar wie op dat moment in de segmenten zit.',
  inBackground: 'Op de achtergrond',
  inBackgroundHint: 'De server verstuurt hem, en je kunt deze pagina sluiten.',
  inBrowserHint:
    'Deze pagina verstuurt hem, dus houd die open. Als je hem sluit, pauzeert de broadcast.',

  getIt: (count, shown) =>
    plural('nl', count, { one: '1 persoon krijgt hem', other: `${shown} personen krijgen hem` }),
  about: (shown) => `Ongeveer ${shown} personen krijgen hem`,
  estimate: 'Tellen duurt hier lang, dus deze aantallen zijn schattingen.',
  counting: 'Bezig met tellen…',
  countAgain: 'Opnieuw tellen',
  countLater: 'Dit zijn de aantallen van nu.',
  skipped: 'Wie hem niet krijgt',
  aboutNumber: (shown) => `ongeveer ${shown}`,
  reasons: {
    without: 'In een segment dat je overslaat',
    hidden: 'Contacten die je met jouw rol niet kunt zien',
    'no-address': 'Zonder e-mailadres',
    blocked: 'Niet benaderen',
    bounced: 'E-mails komen niet aan op hun adres',
    unsubscribed: 'Uitgeschreven',
    got: 'Kreeg deze e-mail al',
    limit: 'Kreeg voorlopig genoeg marketingmails',
    'test-mode': 'Niet toegestaan in de testmodus',
  },

  sendQuestion: (count, shown) =>
    `Versturen naar ${plural('nl', count, { one: '1 persoon', other: `${shown} personen` })}?`,
  aboutQuestion: (shown) => `Versturen naar ongeveer ${shown} personen?`,
  sendText: (version) => `Zij krijgen versie ${version}. Wat verstuurd is, kun je niet terughalen.`,
  testText:
    'De testmodus staat aan, dus alleen toegestane adressen krijgen hem. Bij de anderen staat in de tijdlijn dat er niets is verstuurd.',
  planQuestion: (when) => `Plannen voor ${when}?`,
  planText: 'Zij krijgen de nieuwste versie van dat moment. Tot die tijd kun je hem nog stoppen.',
  plan: 'Plannen',
  started: 'De broadcast is onderweg',
  planned: (when) => `De broadcast is gepland voor ${when}`,

  broadcasts: 'Broadcasts',
  noBroadcasts: 'Nog geen broadcasts',
  noBroadcastsText: 'Hier zie je wat er verstuurd is en wat er gepland is.',
  to: (segments) => `Naar ${segments}`,
  leavingOut: (segments) => `zonder ${segments}`,
  hiddenSegment: 'een segment dat je niet kunt zien',
  statuses: {
    planned: 'Gepland',
    sending: 'Wordt verstuurd',
    paused: 'Gepauzeerd',
    sent: 'Verstuurd',
    stopped: 'Gestopt',
  },
  startsAt: (when) => `Begint op ${when}`,
  startsSoon: 'Begint zo',
  by: (when, who) => `${when}, door ${who}`,
  progress: 'Verstuurde e-mails',
  counts: {
    sent: (shown) => `${shown} verstuurd`,
    waiting: (shown) => `${shown} wachten`,
    sending: (shown) => `${shown} onderweg`,
    failed: (shown) => `${shown} niet verstuurd`,
    held: (shown) => `${shown} tegengehouden`,
    test: (shown) => `${shown} tegengehouden door de testmodus`,
    unclear: (shown) => `${shown} niet duidelijk`,
  },
  notReached: (shown) => `${shown} niet verstuurd voordat hij stopte`,
  limited: (shown) => `${shown} overgeslagen door de frequentielimiet`,
  isTest: 'Deze broadcast blijft tot het einde een test, omdat hij in de testmodus is gestart.',
  nobody: 'Niemand in de segmenten kon hem krijgen.',
  triesAgain: (when) => `De rest lukte nog niet. Vocator probeert het opnieuw om ${when}.`,
  keepOpen: 'Houd deze pagina open. Als je hem sluit, pauzeert de broadcast.',
  otherPage: 'Iemand verstuurt hem vanaf een pagina in de browser.',
  leftPage: (name) => `De broadcast van ${name} is gepauzeerd, omdat je de pagina verliet.`,
  pause: 'Pauzeren',
  goOn: 'Doorgaan',
  goOnHere: 'Doorgaan in deze browser',
  goOnBackground: 'Doorgaan op de achtergrond',
  stop: 'Stoppen',
  stopQuestion: 'Deze broadcast stoppen?',
  stopText: 'Wie hem nog niet kreeg, krijgt hem niet meer. Je kunt hierna niet doorgaan.',
  keepGoing: 'Behouden',
  tooMany: {
    bounces: (count, sent, part) =>
      `Vocator heeft hem gepauzeerd, omdat ${count} van de ${sent} e-mails niet aankwamen (${part}).`,
    spam: (count, sent, part) =>
      `Vocator heeft hem gepauzeerd, omdat ${count} van de ${sent} e-mails als spam zijn gemarkeerd (${part}).`,
  },
  goOnQuestion: 'Toch doorgaan met deze broadcast?',
  goOnRisk:
    'Als te veel e-mails terugkomen of als spam worden gemarkeerd, zetten inboxen je volgende e-mails in de spammap en kan je maildienst je account sluiten. Kijk eerst wie er in de segmenten zitten. Vocator pauzeert deze broadcast niet nog een keer vanzelf.',
  goOnAnyway: 'Toch doorgaan',
  whyPaused: {
    closed: 'De pagina die hem verstuurde, is gesloten.',
    'test-mode':
      'Vocator heeft hem gepauzeerd toen de testmodus uitging. Als je doorgaat, gaat hij naar echte mensen.',
    'no-right':
      'Wie hem maakte, mag geen e-mails meer versturen. Ga door om hem zelf te versturen.',
  },
};

export const sendWords = { en, nl };
