import { plural } from '@vocator/ui-kit';

import type { Detail, Kind, Operator } from '../../../server/src/rules.ts';

type Says = Partial<Record<Operator, string>>;

/** What a rule says after the thing it is about. Some kinds say it in another way. */
export interface OperatorWords {
  usual: Record<Operator, string>;
  of: Partial<Record<Kind, Says>>;
}

/** The words for something that a rule about an event can choose. */
interface DetailWords {
  label: string;
  any: string;
  /** Before a list, and before a part of the text. Only for what people write themselves. */
  some?: string;
  part?: string;
  /** By the value of an option that Vocator made, such as one that stands for many. */
  whole: Record<string, string>;
}

const operators: OperatorWords = {
  usual: {
    ...{ is: 'is', 'is-not': 'is not', contains: 'contains', 'contains-not': 'does not contain' },
    ...{ starts: 'starts with', ends: 'ends with' },
    ...{ more: 'is more than', less: 'is less than', between: 'is between' },
    ...{ today: 'is today', last: 'was in the last', next: 'is in the next' },
    ...{ 'longer-ago': 'was more than', on: 'is on', before: 'is before', after: 'is after' },
    ...{ 'yearly-today': 'is today, in any year', 'yearly-next': 'is, in any year, in the next' },
    ...{ any: 'is one of', all: 'is all of', none: 'is none of' },
    ...{ filled: 'is filled in', empty: 'is not filled in' },
    ...{ same: 'is the same as', differs: 'is not the same as' },
    ...{ 'at-least': 'at least', 'at-most': 'at most', exactly: 'exactly', never: 'never' },
  },
  of: {
    choices: { any: 'includes one of', all: 'includes all of', none: 'includes none of' },
    tags: {
      ...{ any: 'include one of', all: 'include all of', none: 'include none of' },
      ...{ filled: 'are filled in', empty: 'are not filled in' },
    },
    owner: { filled: 'is someone', empty: 'is nobody' },
    campaign: { any: 'one of', none: 'none of' },
  },
};

/** Marketers know these by the name in the address, in every language. */
const utmNames = [
  ...(['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id'] as const),
];
const utmDetails = (any: (name: string) => string) =>
  Object.fromEntries(
    utmNames.map((name) => [name, { label: name, any: any(name), whole: {} }]),
  ) as Record<(typeof utmNames)[number], DetailWords>;

const en = {
  // The list
  newSegment: 'New segment',
  none: 'No segments yet',
  noneText:
    'A segment is a group of people that you choose with rules, by hand, or both. For example everyone in the Netherlands who is not a student.',
  name: 'Name',
  people: 'People',
  updated: 'Last updated',
  notYet: 'Not yet',
  peopleCount: (count: number, shown: string) =>
    plural('en', count, { one: '1 person', other: `${shown} people` }),

  // A new one
  description: 'Description',
  descriptionHint: 'What it is for, so your colleagues know it too.',
  make: 'Make segment',
  made: (name: string) => `${name} is made`,

  // A segment
  gone: 'This segment is not here',
  goneText: 'Someone deleted it.',
  toSegments: 'Go to segments',
  partsOf: 'Parts of this segment',
  overview: 'Overview',
  rules: 'Rules',
  overTime: 'People over time',
  lineLabel: (people: string) => `How many people were in this segment over time. Now: ${people}.`,
  weekOf: (day: string) => `Week of ${day}`,
  noLineYet: 'No line yet',
  noLineYetText: 'It starts when the segment is updated for the first time.',
  noRulesYet: 'Nobody is in it yet',
  toRules: 'Go to the rules',
  edit: 'Edit segment',
  copy: 'Copy',
  copyOf: (name: string) => `${name} (copy)`,
  copied: (name: string) => `${name} is copied`,
  delete: 'Delete segment',
  deleteText:
    'You can restore it from the bin for 30 days, with its rules and whoever you added or removed by hand. The contacts themselves stay.',
  /** Behind its name. */
  misses: 'misses something',
  brokenTitle: (names: string) => `Check the rules of ${names}`,
  broken:
    'A rule is about something that is gone, so other people can be in it than you expect. While a segment is deleted, a rule that someone is in it is true for nobody, and a rule that someone is not in it is true for everyone.',
  inUseTitle: (name: string) => `${name} is in use`,
  inUse: 'You cannot delete it while these segments have a rule about it:',
  inUseHidden:
    'You cannot delete it while a segment has a rule about it. Ask a colleague who may see segments.',
  close: 'Close',
  closedTitle: 'You cannot look into this segment',
  closedText:
    'One of its rules is about a sensitive field. Your role does not let you see those, and who is in the segment would give the value away.',
  save: 'Save',
  undo: 'Undo changes',

  // Next to the rules
  inIt: (count: number) =>
    plural('en', count, {
      one: 'person is in this segment.',
      other: 'people are in this segment.',
    }),
  oneDot: (count: string) => `One dot is ${count} contacts.`,
  withEmail: 'With email address',
  withPhone: 'With phone number',
  haveEmail: (count: number) =>
    plural('en', count, { one: 'has an email address', other: 'have an email address' }),
  havePhone: (count: number) =>
    plural('en', count, { one: 'has a phone number', other: 'have a phone number' }),
  dots: (people: string, all: string) => `${people} of ${all} contacts are in this segment`,
  neverTitle: 'Nobody is added by the rules yet',
  neverText: 'That happens when this command runs on the server:',
  lastUpdate: (when: string) => `Last updated: ${when}`,
  lastMoves: (joined: string, left: string) =>
    `${joined} joined and ${left} left with that update.`,
  changedSince: 'The rules changed after that. Who is in the segment follows with the next update.',
  newest: 'Newest in this segment',

  // Rules
  everyone: 'Everyone who fits this',
  noRules: 'There are no rules yet, so only people that you add by hand are in this segment.',
  noRulesText: 'Add a rule to choose people by what you know about them.',
  addRule: 'Add a rule',
  addGroup: 'Add a group',
  rule: 'Rule',
  group: 'Group',
  ruleAbout: (what: string) => `the rule about ${what}`,
  newRule: 'the new rule',
  groupLabel: 'Rules that belong together',
  not: 'not',
  about: 'What the rule is about',
  chooseAbout: 'Choose what it is about',
  operator: 'What it says',
  value: 'Value',
  from: 'From',
  until: 'Until',
  and: 'and',
  days: 'days',
  daysAgo: 'days ago',
  number: 'Number of days',
  yes: 'Yes',
  no: 'No',
  unknown: 'Not there any more',
  unknownRule: 'Something that is not there now',
  unknownRuleText:
    'This rule is of a plugin that is off, or of a field that is gone. The people stay as they are until you remove the rule, or the plugin is back.',
  notFinished: 'Fill this in, or remove the rule.',
  notRight: 'This does not fit.',
  notFinishedTitle: 'Some rules are not finished.',
  groupPerson: 'Contact',
  groupFields: 'Contact fields',
  groupMore: 'More',
  groupAnswers: 'Answers of the form',
  or: 'or',
  tags: 'Tags',
  owner: 'Owner',
  segment: 'Segment',
  added: 'Added',
  activity: 'Last activity',
  operators,
  inCampaign: 'Now in campaign',
  throughCampaign: 'Went through campaign',
  ofContact: (field: string) => `${field} of the contact`,
  contactField: 'Contact field',
  chooseField: 'Choose a field',

  // Rules about something that people did
  groupEmails: 'Emails',
  groupVisits: 'Website visits',
  howMany: 'How many',
  howManyNumber: 'Number',
  times: (count: number) => plural('en', count, { one: 'time', other: 'times' }),
  when: 'When',
  whenever: 'at any time',
  periods: {
    ...{ today: 'today', last: 'in the last', 'longer-ago': 'more than' },
    ...{ on: 'on', before: 'before', after: 'after', between: 'between' },
  } as Says,
  which: (what: string) => `Which ones: ${what}`,
  any: 'any',
  oneOf: 'one of',
  closedRule:
    'Your role does not let you see emails, so it does not say here which ones it is about.',
  closedPluginRule: 'Your role does not let you see what this rule is about.',
  closedScoreRule:
    'Your role does not let you see scores, so it does not say here what the rule is.',
  groupScores: 'Scores',
  /** For a rule about a score that this person may not see. */
  score: 'A score',
  scorePoints: (score: string) => `${score} (points)`,
  scoreLevel: (score: string) => `${score} (level)`,
  emails: {
    ...{ received: 'Received an email', opened: 'Opened an email' },
    clicked: 'Clicked in an email',
    notOpened: 'Received but did not open',
    notClicked: 'Received but did not click',
    /** Before the names of emails for which Vocator does not find it out. */
    unknownOpens:
      'Vocator does not see who opens these emails, so only people who click in them count:',
    unknownClicks: 'Vocator does not follow the links in these emails, so nobody counts for them:',
    changeIt: 'You can change it under Advanced, in the details of the email.',
    anyOpened:
      'Only emails that count opens per person count here. Someone who clicked counts as well.',
    anyClicked: 'Emails that do not follow clicks do not count here.',
    unknownNotOpened: 'Vocator does not see who opens these emails, so nobody counts for them:',
    anyNotOpened: 'Only emails that count opens per person count here.',
    neverOpened:
      'People who did not receive an email are in it too. To leave them out, choose “Received but did not open”.',
    neverClicked:
      'People who did not receive an email are in it too. To leave them out, choose “Received but did not click”.',
    neverLink:
      'People who did not receive an email are in it too. To leave them out, add the rule “Received an email”.',
    linksFailed: 'The links did not load. Reload the page and try again.',
    unit: (count: number) => plural('en', count, { one: 'email', other: 'emails' }),
  },
  visits: {
    ...{ last: 'Last visit to a website', page: 'Visited a page' },
    ...{ utm: 'Came from a UTM value', device: 'Visited with a device' },
    ...{ bottom: 'Scrolled to the bottom', link: 'Clicked a link to another website' },
    ...{ download: 'Downloaded a file', search: 'Searched on a website' },
    event: 'Event from your website',
    ...{ anyUtm: 'any UTM value', addUtm: 'Add a UTM value' },
    /** Below the field for a page. */
    pageHint: 'Such as /pricing on every website, or example.com/pricing on one.',
    never: 'People who never visited, or did not agree to being followed, are in it too.',
    unit: (count: number) => plural('en', count, { one: 'visit', other: 'visits' }),
  },
  details: {
    email: {
      label: 'Emails',
      any: 'any email',
      whole: { marketing: 'any marketing email', service: 'any service email' },
    },
    link: {
      label: 'Link',
      any: 'any link',
      some: 'link is one of',
      part: 'link contains',
      whole: {},
    },
    page: { label: 'Page', any: 'any page', whole: {} },
    to: { label: 'Address', any: 'any address', whole: {} },
    file: { label: 'File', any: 'any file', whole: {} },
    words: { label: 'Search text', any: 'any search text', whole: {} },
    name: { label: 'Name', any: 'any name', whole: {} },
    value: { label: 'Value', any: 'any value', whole: {} },
    ...utmDetails((name) => `any ${name}`),
    device: {
      label: 'Device',
      any: 'any device',
      whole: { computer: 'Computer', phone: 'Phone', tablet: 'Tablet' },
    },
  } satisfies Record<string, DetailWords>,

  // People
  show: 'Which people',
  in: 'In the segment',
  addedByHand: 'Added by hand',
  removedByHand: 'Removed by hand',
  contact: 'Contact',
  since: 'In it since',
  how: 'How',
  byRules: 'By the rules',
  byHand: 'By hand',
  joined: 'Joined',
  left: 'Left',
  nobody: 'Nobody is in this segment',
  nobodyText: 'People come in with the next update, or when you add them by hand.',
  nobodyAdded: 'You added nobody by hand',
  nobodyRemoved: 'You removed nobody by hand',
  byHandText: 'What you choose by hand stays that way, whatever the rules say.',
  addSomeone: 'Add someone',
  addSomeoneText: 'They stay in the segment, whatever the rules say.',
  search: 'Name, email, phone or external ID',
  searchSegments: 'Search segments',
  notFound: 'No segments found',
  notFoundText: 'Try another word or category.',
  found: (count: number, shown: string) => (count === 1 ? '1 segment' : `${shown} segments`),
  add: 'Add',
  addPerson: (name: string) => `Add ${name}`,
  isAdded: 'Added',
  nobodyFound: 'No contacts found',
  remove: 'Remove from the segment',
  addAgain: 'Add to the segment',
  followRules: 'Leave it to the rules',
  personAdded: (name: string, segment: string) => `${name} is added to ${segment}`,
  personRemoved: (name: string, segment: string) => `${name} is removed from ${segment}`,
  personFollows: (name: string) => `The next update decides if ${name} is in it`,

  // The filter above the contacts
  filter: 'Filter',
  filterCount: (count: number) => plural('en', count, { one: '1 rule', other: `${count} rules` }),
  apply: 'Show contacts',
  clearFilter: 'Clear filter',
  filterFailed: 'This filter does not work any more',
  filterFailedText: 'Something in its rules is gone, or your role does not let you use it.',
  saveAs: 'Save as segment',
  saveAsText:
    'The segment gets the rules of this filter. People come in with the next update of the segments.',

  // On the page of a contact
  noSegments: 'Not in a segment',
  rulesAdded: (when: string) => `Added by the rules. ${when}`,
  /** In the place of a name in the next two. */
  byApp: (app: string) => `the app ${app}`,
  handAdded: (who: string | null, when: string) =>
    `Added by ${who ?? 'someone who is not here any more'}. ${when}`,
  handRemoved: (who: string | null, when: string) =>
    `Removed by ${who ?? 'someone who is not here any more'}. ${when}`,
  toSegment: 'Go to this segment',
  showAll: (count: string) => `Show all ${count}`,
  showFewer: 'Show fewer',
  addTo: 'Add to a segment',
};

const nl: typeof en = {
  newSegment: 'Nieuw segment',
  none: 'Nog geen segmenten',
  noneText:
    'Een segment is een groep mensen die je kiest met regels, met de hand, of allebei. Bijvoorbeeld iedereen in Nederland die geen student is.',
  name: 'Naam',
  people: 'Mensen',
  updated: 'Laatst bijgewerkt',
  notYet: 'Nog niet',
  peopleCount: (count, shown) =>
    plural('nl', count, { one: '1 persoon', other: `${shown} mensen` }),

  description: 'Omschrijving',
  descriptionHint: 'Waar het voor is, zodat je collega’s dat ook weten.',
  make: 'Segment maken',
  made: (name) => `${name} is gemaakt`,

  gone: 'Dit segment is hier niet',
  goneText: 'Iemand heeft het verwijderd.',
  toSegments: 'Naar segmenten',
  partsOf: 'Onderdelen van dit segment',
  overview: 'Overzicht',
  rules: 'Regels',
  overTime: 'Mensen door de tijd',
  lineLabel: (people) => `Hoeveel mensen er in dit segment zaten door de tijd. Nu: ${people}.`,
  weekOf: (day) => `Week van ${day}`,
  noLineYet: 'Nog geen lijn',
  noLineYetText: 'Die begint als het segment voor het eerst wordt bijgewerkt.',
  noRulesYet: 'Er zit nog niemand in',
  toRules: 'Naar de regels',
  edit: 'Segment bewerken',
  copy: 'Kopiëren',
  copyOf: (name) => `${name} (kopie)`,
  copied: (name) => `${name} is gekopieerd`,
  delete: 'Segment verwijderen',
  deleteText:
    'Je kunt het 30 dagen lang terugzetten uit de prullenbak, met de regels en wie je er met de hand in of uit hebt gezet. De contacten zelf blijven.',
  misses: 'mist iets',
  brokenTitle: (names) => `Controleer de regels van ${names}`,
  broken:
    'Een regel gaat over iets wat weg is, dus er kunnen andere mensen in zitten dan je verwacht. Zolang een segment verwijderd is, klopt een regel dat iemand erin zit voor niemand, en een regel dat iemand er niet in zit voor iedereen.',
  inUseTitle: (name) => `${name} is in gebruik`,
  inUse: 'Je kunt het niet verwijderen zolang deze segmenten er een regel over hebben:',
  inUseHidden:
    'Je kunt het niet verwijderen zolang een segment er een regel over heeft. Vraag een collega die segmenten mag zien.',
  close: 'Sluiten',
  closedTitle: 'Je kunt niet in dit segment kijken',
  closedText:
    'Een van de regels gaat over een gevoelig veld. Je rol laat je die niet zien, en wie er in het segment zit zou de waarde verraden.',
  save: 'Opslaan',
  undo: 'Wijzigingen terugdraaien',

  inIt: (count) =>
    plural('nl', count, {
      ...{ one: 'persoon zit in dit segment.', other: 'mensen zitten in dit segment.' },
    }),
  oneDot: (count) => `Eén stip is ${count} contacten.`,
  withEmail: 'Met e-mailadres',
  withPhone: 'Met telefoonnummer',
  haveEmail: (count) =>
    plural('nl', count, { one: 'heeft een e-mailadres', other: 'hebben een e-mailadres' }),
  havePhone: (count) =>
    plural('nl', count, { one: 'heeft een telefoonnummer', other: 'hebben een telefoonnummer' }),
  dots: (people, all) => `${people} van de ${all} contacten zitten in dit segment`,
  neverTitle: 'De regels hebben nog niemand toegevoegd',
  neverText: 'Dat gebeurt als dit commando op de server draait:',
  lastUpdate: (when) => `Laatst bijgewerkt: ${when}`,
  lastMoves: (joined, left) => `Bij die update kwamen er ${joined} bij en gingen er ${left} uit.`,
  changedSince:
    'Daarna zijn de regels gewijzigd. Wie er in het segment zit, volgt bij de volgende update.',
  newest: 'Nieuwste in dit segment',

  everyone: 'Iedereen die hierbij past',
  noRules:
    'Er zijn nog geen regels, dus alleen mensen die je met de hand toevoegt zitten in dit segment.',
  noRulesText: 'Voeg een regel toe om mensen te kiezen op wat je van ze weet.',
  addRule: 'Regel toevoegen',
  addGroup: 'Groep toevoegen',
  rule: 'Regel',
  group: 'Groep',
  ruleAbout: (what) => `de regel over ${what}`,
  newRule: 'de nieuwe regel',
  groupLabel: 'Regels die bij elkaar horen',
  not: 'niet',
  about: 'Waar de regel over gaat',
  chooseAbout: 'Kies waar het over gaat',
  operator: 'Wat de regel zegt',
  value: 'Waarde',
  from: 'Van',
  until: 'Tot en met',
  and: 'en',
  days: 'dagen',
  daysAgo: 'dagen geleden',
  number: 'Aantal dagen',
  yes: 'Ja',
  no: 'Nee',
  unknown: 'Bestaat niet meer',
  unknownRule: 'Iets wat er nu niet is',
  unknownRuleText:
    'Deze regel hoort bij een plugin die uit staat, of bij een veld dat weg is. De mensen blijven zoals ze zijn, tot je de regel verwijdert of de plugin terug is.',
  notFinished: 'Vul dit in, of verwijder de regel.',
  notRight: 'Dit past niet.',
  notFinishedTitle: 'Sommige regels zijn niet af.',
  groupPerson: 'Contact',
  groupFields: 'Contactvelden',
  groupMore: 'Meer',
  groupAnswers: 'Antwoorden van het formulier',
  or: 'of',
  tags: 'Tags',
  owner: 'Eigenaar',
  segment: 'Segment',
  added: 'Toegevoegd',
  activity: 'Laatste activiteit',
  inCampaign: 'Nu in campagne',
  throughCampaign: 'Doorliep campagne',
  ofContact: (field) => `${field} van het contact`,
  contactField: 'Contactveld',
  chooseField: 'Kies een veld',

  groupEmails: 'E-mails',
  groupVisits: 'Websitebezoeken',
  howMany: 'Hoeveel',
  howManyNumber: 'Aantal',
  times: () => 'keer',
  when: 'Wanneer',
  whenever: 'op elk moment',
  periods: {
    ...{ today: 'vandaag', last: 'in de afgelopen', 'longer-ago': 'meer dan' },
    ...{ on: 'op', before: 'voor', after: 'na', between: 'tussen' },
  },
  which: (what) => `Welke: ${what}`,
  any: 'alle',
  oneOf: 'een van',
  closedRule: 'Je rol laat je geen e-mails zien, dus staat hier niet over welke de regel gaat.',
  closedPluginRule: 'Je rol laat je niet zien waar deze regel over gaat.',
  closedScoreRule: 'Je rol laat je geen scores zien, dus staat hier niet wat de regel is.',
  groupScores: 'Scores',
  score: 'Een score',
  scorePoints: (score) => `${score} (punten)`,
  scoreLevel: (score) => `${score} (niveau)`,
  emails: {
    ...{ received: 'Ontving een e-mail', opened: 'Opende een e-mail' },
    clicked: 'Klikte in een e-mail',
    notOpened: 'Ontving maar opende niet',
    notClicked: 'Ontving maar klikte niet',
    unknownOpens:
      'Vocator ziet niet wie deze e-mails opent, dus alleen mensen die erin klikken tellen mee:',
    unknownClicks: 'Vocator volgt de links in deze e-mails niet, dus niemand telt ervoor mee:',
    changeIt: 'Je kunt het wijzigen onder Geavanceerd, in de details van de e-mail.',
    anyOpened:
      'Alleen e-mails die openingen per persoon tellen, tellen hier mee. Wie klikte, telt ook mee.',
    anyClicked: 'E-mails die geen klikken volgen, tellen hier niet mee.',
    unknownNotOpened: 'Vocator ziet niet wie deze e-mails opent, dus niemand telt ervoor mee:',
    anyNotOpened: 'Alleen e-mails die openingen per persoon tellen, tellen hier mee.',
    neverOpened:
      'Mensen die geen e-mail ontvingen, zitten er ook in. Kies “Ontving maar opende niet” om hen eruit te laten.',
    neverClicked:
      'Mensen die geen e-mail ontvingen, zitten er ook in. Kies “Ontving maar klikte niet” om hen eruit te laten.',
    neverLink:
      'Mensen die geen e-mail ontvingen, zitten er ook in. Voeg de regel “Ontving een e-mail” toe om hen eruit te laten.',
    linksFailed: 'De links zijn niet geladen. Laad de pagina opnieuw en probeer het nog eens.',
    unit: (count) => plural('nl', count, { one: 'e-mail', other: 'e-mails' }),
  },
  visits: {
    ...{ last: 'Laatste bezoek aan een website', page: 'Bezocht een pagina' },
    ...{ utm: 'Kwam via een UTM-waarde', device: 'Bezocht met een apparaat' },
    ...{ bottom: 'Scrolde tot onderaan', link: 'Klikte op een link naar een andere website' },
    ...{ download: 'Downloadde een bestand', search: 'Zocht op een website' },
    event: 'Gebeurtenis van je website',
    ...{ anyUtm: 'elke UTM-waarde', addUtm: 'UTM-waarde toevoegen' },
    pageHint: 'Zoals /prijzen op elke website, of example.com/prijzen op één.',
    never:
      'Mensen die nooit op bezoek kwamen, of niet akkoord gingen met volgen, zitten er ook in.',
    unit: (count) => plural('nl', count, { one: 'bezoek', other: 'bezoeken' }),
  },
  details: {
    email: {
      label: 'E-mails',
      any: 'elke e-mail',
      whole: { marketing: 'elke marketingmail', service: 'elke servicemail' },
    },
    link: {
      label: 'Link',
      any: 'elke link',
      some: 'link is een van',
      part: 'link bevat',
      whole: {},
    },
    page: { label: 'Pagina', any: 'elke pagina', whole: {} },
    to: { label: 'Adres', any: 'elk adres', whole: {} },
    file: { label: 'Bestand', any: 'elk bestand', whole: {} },
    words: { label: 'Zoektekst', any: 'elke zoektekst', whole: {} },
    name: { label: 'Naam', any: 'elke naam', whole: {} },
    value: { label: 'Waarde', any: 'elke waarde', whole: {} },
    ...utmDetails((name) => `elke ${name}`),
    device: {
      label: 'Apparaat',
      any: 'elk apparaat',
      whole: { computer: 'Computer', phone: 'Telefoon', tablet: 'Tablet' },
    },
  },
  operators: {
    usual: {
      ...{ is: 'is', 'is-not': 'is niet', contains: 'bevat', 'contains-not': 'bevat niet' },
      ...{ starts: 'begint met', ends: 'eindigt op' },
      ...{ more: 'is meer dan', less: 'is minder dan', between: 'is tussen' },
      ...{ today: 'is vandaag', last: 'was in de afgelopen', next: 'is in de komende' },
      ...{ 'longer-ago': 'was meer dan', on: 'is op', before: 'is voor', after: 'is na' },
      'yearly-today': 'is vandaag, in elk jaar',
      'yearly-next': 'is, in elk jaar, in de komende',
      ...{ any: 'is een van', all: 'is alle van', none: 'is geen van' },
      ...{ filled: 'is ingevuld', empty: 'is niet ingevuld' },
      ...{ same: 'is hetzelfde als', differs: 'is niet hetzelfde als' },
      ...{ 'at-least': 'minstens', 'at-most': 'hoogstens', exactly: 'precies', never: 'nooit' },
    },
    of: {
      choices: { any: 'bevat een van', all: 'bevat alle van', none: 'bevat geen van' },
      tags: {
        ...{ any: 'bevatten een van', all: 'bevatten alle van', none: 'bevatten geen van' },
        ...{ filled: 'zijn ingevuld', empty: 'zijn niet ingevuld' },
      },
      owner: { filled: 'is iemand', empty: 'is niemand' },
      campaign: { any: 'een van', none: 'geen van' },
    },
  },

  show: 'Welke mensen',
  in: 'In het segment',
  addedByHand: 'Met de hand toegevoegd',
  removedByHand: 'Met de hand verwijderd',
  contact: 'Contact',
  since: 'Zit erin sinds',
  how: 'Hoe',
  byRules: 'Door de regels',
  byHand: 'Met de hand',
  joined: 'Erbij gekomen',
  left: 'Eruit gegaan',
  nobody: 'Er zit niemand in dit segment',
  nobodyText: 'Mensen komen erin bij de volgende update, of als je ze met de hand toevoegt.',
  nobodyAdded: 'Je hebt niemand met de hand toegevoegd',
  nobodyRemoved: 'Je hebt niemand met de hand verwijderd',
  byHandText: 'Wat je met de hand kiest, blijft zo, wat de regels ook zeggen.',
  addSomeone: 'Iemand toevoegen',
  addSomeoneText: 'Die blijft in het segment, wat de regels ook zeggen.',
  search: 'Naam, e-mail, telefoon of extern ID',
  searchSegments: 'Segmenten zoeken',
  notFound: 'Geen segmenten gevonden',
  notFoundText: 'Probeer een ander woord of een andere categorie.',
  found: (count, shown) => (count === 1 ? '1 segment' : `${shown} segmenten`),
  add: 'Toevoegen',
  addPerson: (name) => `${name} toevoegen`,
  isAdded: 'Toegevoegd',
  nobodyFound: 'Geen contacten gevonden',
  remove: 'Uit het segment verwijderen',
  addAgain: 'Aan het segment toevoegen',
  followRules: 'Aan de regels overlaten',
  personAdded: (name, segment) => `${name} is toegevoegd aan ${segment}`,
  personRemoved: (name, segment) => `${name} is verwijderd uit ${segment}`,
  personFollows: (name) => `De volgende update bepaalt of ${name} erin zit`,

  filter: 'Filter',
  filterCount: (count) => plural('nl', count, { one: '1 regel', other: `${count} regels` }),
  apply: 'Contacten tonen',
  clearFilter: 'Filter wissen',
  filterFailed: 'Dit filter werkt niet meer',
  filterFailedText: 'Iets in de regels is weg, of je rol laat het je niet gebruiken.',
  saveAs: 'Opslaan als segment',
  saveAsText:
    'Het segment krijgt de regels van dit filter. Mensen komen erin bij de volgende update van de segmenten.',

  noSegments: 'Zit niet in een segment',
  rulesAdded: (when) => `Toegevoegd door de regels. ${when}`,
  byApp: (app) => `de app ${app}`,
  handAdded: (who, when) => `Toegevoegd door ${who ?? 'iemand die er niet meer is'}. ${when}`,
  handRemoved: (who, when) => `Verwijderd door ${who ?? 'iemand die er niet meer is'}. ${when}`,
  toSegment: 'Naar dit segment',
  showAll: (count) => `Toon alle ${count}`,
  showFewer: 'Toon minder',
  addTo: 'Aan een segment toevoegen',
};

export const segmentWords = { en, nl };

/** Only for the details of Vocator. Those of a plugin bring their own title. */
export const wordsOfDetail = (
  { details }: typeof en,
  { key, title }: Pick<Detail, 'key' | 'title'>,
): DetailWords | undefined =>
  !title && Object.hasOwn(details, key) ? details[key as keyof typeof details] : undefined;

/** What a rule about an event counts. Opening a page twice is two times, in the same visit. */
export const unitOf = (text: typeof en, on: string, count: number) => {
  if (on.startsWith('email:')) {
    return text.emails.unit(count);
  }
  return on === 'visit:utm' || on === 'visit:device' ? text.visits.unit(count) : text.times(count);
};

/** For a rule that chose something that this person may not see. */
export const closedWords = (text: typeof en, on: string) => {
  if (isAboutScore(on)) {
    return text.closedScoreRule;
  }
  return on.startsWith('email:') ? text.closedRule : text.closedPluginRule;
};

/** Whether a rule is about the points or the level of a score. */
export const isAboutScore = (on: string) => /^(score|level):/.test(on);
