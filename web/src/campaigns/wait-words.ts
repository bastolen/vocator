/** The words of the steps "Split on an email" and "Wait until". */
const en = {
  kinds: { until: 'Wait until', response: 'Split on an email' },
  email: 'Which email',
  chooseEmail: 'Choose an email',
  noEmails: 'Add a step with an email before this one. Then you can choose it here.',
  responseText:
    'Vocator looks at the moment that someone comes here. So put a wait before it, or use Wait until. Someone takes the first path that fits.',
  did: 'What someone did',
  dids: {
    clicked: 'Clicked any link',
    link: 'Clicked a certain link',
    opened: 'Opened the email',
    bounced: 'The email did not arrive',
  },
  openedHint:
    'Some email programs hide this, and others open every email by themselves. A click is more certain.',
  link: 'Link',
  chooseLink: 'Choose a link',
  noLinks: 'There are no links in this email, or it is not published yet.',
  linksFailed: 'The links of this email did not load. Close this step and open it again.',
  elseText: 'Whoever did none of this, or did not get the email.',

  // The names of paths, without a name of their own
  paths: {
    clicked: 'Clicked',
    link: (link: string) => `Clicked ${link}`,
    opened: 'Opened',
    bounced: 'Did not arrive',
  },
  happened: 'In time',
  late: 'Not in time',

  untilText:
    'Someone goes on as soon as it happens, on the path In time. When it takes too long, they take the path Not in time.',
  what: 'Wait until',
  whats: {
    email: 'Someone does something with an email',
    form: 'Someone sends a form',
    segment: 'Someone is in a segment',
    page: 'Someone visits a page',
    event: 'Someone does something on a website',
    contact: 'The contact fits rules',
  },
  ofPlugins: 'From plugins',
  gonePlugin: (plugin: string) => `Something from ${plugin}`,
  formHint:
    'An entry counts from the start of the campaign. The entry that started it does not count.',
  segmentHint: 'Whoever is in it already goes on right away.',
  happens: 'What someone does',
  events: {
    bottom: 'Scrolls to the bottom of a page',
    link: 'Clicks a link to another website',
    download: 'Downloads a file',
    search: 'Searches on a website',
    event: 'An event from your website',
  },
  about: {
    ...{ bottom: 'Page', link: 'Address', download: 'File', search: 'Search text', event: 'Name' },
  },
  aboutIs: {
    ...{ any: 'Any', is: 'Is', starts: 'Starts with', contains: 'Contains' },
  },
  textOf: (about: string) => `${about}: text`,
  eventsHint:
    'It counts from the start of the campaign, and only for someone who agreed to being followed.',
  page: 'Page',
  pageIs: {
    is: 'The address is',
    starts: 'The address starts with',
    contains: 'The address contains',
  },
  address: 'Address',
  pageHint:
    'Such as /pricing on every website, or example.com/pricing on one. A visit counts from the start of the campaign, and only of someone who agreed to being followed.',
  eventHint: 'It counts from the start of the campaign.',
  rules: 'Rules',
  rulesHint: 'Whoever fits them already goes on right away.',
  rulesText: 'Someone goes on as soon as their contact fits these rules.',
  noRules: 'No rules yet',
  rulesGone: 'It was deleted. Remove the rule.',
  same: 'Only when this is the same',
  sameHint: 'Such as the same course as at the start.',
  sameOf: (place: string) => `Pair ${place}`,
  value: 'What they fill in',
  given: 'What comes with it',
  as: 'Is the same as',
  choose: 'Choose',
  addSame: 'Add what is the same',
  removeSame: (place: string) => `Remove pair ${place}`,
  limit: 'At most',

  // On the canvas
  on: {
    clicked: (email: string) => `Click in ${email}`,
    link: (email: string, link: string) => `Click on ${link} in ${email}`,
    opened: (email: string) => `${email} is opened`,
    bounced: (email: string) => `${email} does not arrive`,
  },
  sent: (form: string) => `Form sent: ${form}`,
  atMost: (time: string) => `At most ${time}`,
  inSegment: (segment: string) => `In ${segment}`,
  does: {
    bottom: 'Scrolls to the bottom',
    link: 'Goes to another website',
    download: 'Downloads a file',
    search: 'Searches on a website',
    event: 'Event from your website',
  },
  doesWith: {
    is: (did: string, text: string) => `${did}: ${text}`,
    starts: (did: string, text: string) => `${did}: starts with ${text}`,
    contains: (did: string, text: string) => `${did}: contains ${text}`,
  },
  visits: {
    is: (page: string) => `Visits ${page}`,
    starts: (page: string) => `Visits a page that starts with ${page}`,
    contains: (page: string) => `Visits a page with ${page} in it`,
  },
  fits: 'The contact fits the rules',
};
export type WaitWords = typeof en;

const nl: WaitWords = {
  kinds: { until: 'Wachten tot', response: 'Splitsen op een e-mail' },
  email: 'Welke e-mail',
  chooseEmail: 'Kies een e-mail',
  noEmails: 'Voeg vóór deze stap een stap met een e-mail toe. Dan kun je die hier kiezen.',
  responseText:
    'Vocator kijkt op het moment dat iemand hier komt. Zet er dus een wachttijd voor, of gebruik Wachten tot. Iemand neemt het eerste pad dat past.',
  did: 'Wat iemand deed',
  dids: {
    clicked: 'Klikte op een link',
    link: 'Klikte op een bepaalde link',
    opened: 'Opende de e-mail',
    bounced: 'De e-mail kwam niet aan',
  },
  openedHint:
    'Sommige e-mailprogramma’s verbergen dit, en andere openen elke e-mail vanzelf. Een klik is zekerder.',
  link: 'Link',
  chooseLink: 'Kies een link',
  noLinks: 'Er staan geen links in deze e-mail, of die is nog niet gepubliceerd.',
  linksFailed: 'De links van deze e-mail zijn niet geladen. Sluit deze stap en open die opnieuw.',
  elseText: 'Wie dit allemaal niet deed, of de e-mail niet kreeg.',

  paths: {
    clicked: 'Geklikt',
    link: (link) => `Geklikt op ${link}`,
    opened: 'Geopend',
    bounced: 'Niet aangekomen',
  },
  happened: 'Op tijd',
  late: 'Niet op tijd',

  untilText:
    'Iemand gaat verder zodra het gebeurt, op het pad Op tijd. Duurt het te lang, dan neemt diegene het pad Niet op tijd.',
  what: 'Wachten tot',
  whats: {
    email: 'Iemand iets doet met een e-mail',
    form: 'Iemand een formulier verstuurt',
    segment: 'Iemand in een segment zit',
    page: 'Iemand een pagina bezoekt',
    event: 'Iemand iets doet op een website',
    contact: 'Het contact bij regels past',
  },
  ofPlugins: 'Van plugins',
  gonePlugin: (plugin) => `Iets van ${plugin}`,
  formHint:
    'Een inzending telt vanaf de start van de campagne. De inzending die de campagne startte, telt niet mee.',
  segmentHint: 'Wie er al in zit, gaat meteen verder.',
  happens: 'Wat iemand doet',
  events: {
    bottom: 'Scrolt tot onderaan een pagina',
    link: 'Klikt op een link naar een andere website',
    download: 'Downloadt een bestand',
    search: 'Zoekt op een website',
    event: 'Een gebeurtenis van je website',
  },
  about: {
    ...{ bottom: 'Pagina', link: 'Adres', download: 'Bestand', search: 'Zoektekst', event: 'Naam' },
  },
  aboutIs: {
    ...{ any: 'Maakt niet uit', is: 'Is', starts: 'Begint met', contains: 'Bevat' },
  },
  textOf: (about) => `${about}: tekst`,
  eventsHint:
    'Het telt vanaf de start van de campagne, en alleen voor wie akkoord ging met volgen.',
  page: 'Pagina',
  pageIs: { is: 'Het adres is', starts: 'Het adres begint met', contains: 'Het adres bevat' },
  address: 'Adres',
  pageHint:
    'Zoals /prijzen op elke website, of example.com/prijzen op één. Een bezoek telt vanaf de start van de campagne, en alleen van wie akkoord ging met volgen.',
  eventHint: 'Het telt vanaf de start van de campagne.',
  rules: 'Regels',
  rulesHint: 'Wie er al bij past, gaat meteen verder.',
  rulesText: 'Iemand gaat verder zodra het contact bij deze regels past.',
  noRules: 'Nog geen regels',
  rulesGone: 'Het is verwijderd. Verwijder de regel.',
  same: 'Alleen als dit hetzelfde is',
  sameHint: 'Zoals dezelfde cursus als bij de start.',
  sameOf: (place) => `Paar ${place}`,
  value: 'Wat diegene invult',
  given: 'Wat ermee meekomt',
  as: 'Is hetzelfde als',
  choose: 'Kies',
  addSame: 'Toevoegen wat hetzelfde is',
  removeSame: (place) => `Paar ${place} verwijderen`,
  limit: 'Hoogstens',

  on: {
    clicked: (email) => `Klik in ${email}`,
    link: (email, link) => `Klik op ${link} in ${email}`,
    opened: (email) => `${email} is geopend`,
    bounced: (email) => `${email} komt niet aan`,
  },
  sent: (form) => `Formulier verstuurd: ${form}`,
  atMost: (time) => `Hoogstens ${time}`,
  inSegment: (segment) => `In ${segment}`,
  does: {
    bottom: 'Scrolt tot onderaan',
    link: 'Gaat naar een andere website',
    download: 'Downloadt een bestand',
    search: 'Zoekt op een website',
    event: 'Gebeurtenis van je website',
  },
  doesWith: {
    is: (did, text) => `${did}: ${text}`,
    starts: (did, text) => `${did}: begint met ${text}`,
    contains: (did, text) => `${did}: bevat ${text}`,
  },
  visits: {
    is: (page) => `Bezoekt ${page}`,
    starts: (page) => `Bezoekt een pagina die begint met ${page}`,
    contains: (page) => `Bezoekt een pagina met ${page} erin`,
  },
  fits: 'Het contact past bij de regels',
};

export const waitWords = { en, nl };
