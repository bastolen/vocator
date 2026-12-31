import { plural } from '@vocator/ui-kit';

const en = {
  entries: 'Entries',
  entriesOf: (form: string, count: string) => `${count} entries of ${form}`,
  title: (form: string) => `Entries of ${form}`,
  spam: 'Spam',
  search: 'Search in answers',
  found: (count: number, shown: string) =>
    plural('en', count, { one: '1 entry', other: `${shown} entries` }),
  filter: 'Filter',
  filtersOn: (count: number) => plural('en', count, { one: '1 filter', other: `${count} filters` }),
  from: 'From',
  to: 'Up to and including',
  anyAnswer: 'Every answer',
  yes: 'Yes',
  no: 'No',
  clear: 'Clear filter',
  columns: 'Columns',
  none: 'No entries yet',
  noneText: 'What visitors send with this form shows up here.',
  noSpam: 'No suspected spam',
  noSpamText: 'Entries that look like spam wait here, and change no contact.',
  notFound: 'No entry fits this',
  notFoundText: 'Try other words, or another filter.',

  failed: 'Something went wrong',
  result: 'Result',
  everyResult: 'Every entry',
  keep: 'How long entries stay',
  keepText:
    'After this time, the command form:entry:clean-up deletes the entries of this form for good. What they changed in contacts stays. Suspected spam goes after 30 days at the latest.',
  keepFor: 'Delete entries',
  keepAlways: 'Never',
  keepDays: (count: number) =>
    plural('en', count, { one: 'After 1 day', other: `After ${count} days` }),
  keepDone: 'How long entries stay is saved',
  save: 'Save',

  // A file with entries
  export: 'Export',
  exportTitle: 'Export entries',
  exportText: (count: number, shown: string) =>
    plural('en', count, {
      one: 'The file has the 1 entry that you see in the list now.',
      other: `The file has the ${shown} entries that you see in the list now.`,
    }),
  exportHint: 'The timeline of every contact will say that you exported their answers.',
  download: (count: number, shown: string) =>
    plural('en', count, { one: 'Download 1 entry', other: `Download ${shown} entries` }),
  downloadReason: (count: number, shown: string) =>
    plural('en', count, { one: 'download 1 entry', other: `download ${shown} entries` }),

  sentAt: 'Sent',
  contact: 'Contact',
  noContact: 'No contact',
  otherContact: 'A contact that you cannot open',
  address: 'IP address',
  noAnswer: 'No answer',
  hidden: 'Hidden',
  hiddenText: 'Your role does not let you see sensitive contact fields.',
  /** For a question that is not in the form any more. */
  goneQuestion: (name: string) => `${name}, not in the form any more`,
  notKept: 'The contact field cannot hold this answer, so it is only here.',
  /** Why an answer about who someone is did not go to the contact. */
  whyNotKept: {
    unknown: 'No contact has this ID, so it was not used.',
    shared: 'More than one contact has this ID, so it was not used.',
    'other-contact': 'This is of another contact, so it was not used. They may be the same person.',
  },

  // One entry
  entry: (when: string) => `Entry of ${when}`,
  answers: 'Answers',
  about: 'About this entry',
  form: 'Form',
  page: 'Page',
  app: 'App',
  unknown: 'Not known',
  agreedTo: (text: string) => `Agreed to: ${text}`,
  wasTicked: 'The box was ticked in advance.',
  whyNoContact: 'This entry is from before every entry got a contact.',
  problem: 'The answers did not go to a contact',
  problemText: 'Something went wrong in Vocator. The log of the server says what.',
  suspected: 'This looks like spam',
  suspectedText: 'It did not change any contact. If it is real, choose Not spam.',
  reasons: {
    trap: 'A field that people do not see was filled in.',
    fast: 'The form was sent faster than people can fill it in.',
    many: 'Many entries came from the same IP address in a short time.',
    puzzle: 'The check that every browser does was wrong.',
  } as Record<string, string>,
  byPlugin: (check: string) => `Found by the check ${check}.`,
  notSpam: 'Not spam',
  notSpamDone: 'The entry is not spam any more',
  notSpamTitle: 'This entry is not spam',
  notSpamText: 'It gets its contact, and what the form does after sending happens now.',
  startsCampaigns: 'Start the campaigns of this form',
  startsCampaignsHint: 'As with every other entry.',
  endsSpam: 'End the route for suspected spam',
  endsSpamHint: 'Otherwise the steps that are left there still happen.',
  deleteEntry: 'Delete entry',
  deleteQuestion: 'Delete this entry?',
  deleteText:
    'The answers go away for good. What they changed in a contact stays. An anonymous contact goes too when this was its last entry, unless it has a note, an owner or recent website visits.',
  deleted: 'The entry is deleted',

  // In a test of an email
  answersOf: 'Answers of a form',
  answersOfHint:
    'For merge tags such as {{entry:course}}. Choose a form to use the answers of a real entry.',
  examples: 'Examples',
  oneEntry: 'Entry',
  oneEntryHint: 'The newest entries come first. Type a word of an answer to find another one.',
  findEntry: 'Choose an entry',
};

const nl: typeof en = {
  entries: 'Inzendingen',
  entriesOf: (form, count) => `${count} inzendingen van ${form}`,
  title: (form) => `Inzendingen van ${form}`,
  spam: 'Spam',
  search: 'Zoeken in antwoorden',
  found: (count, shown) =>
    plural('nl', count, { one: '1 inzending', other: `${shown} inzendingen` }),
  filter: 'Filter',
  filtersOn: (count) => plural('nl', count, { one: '1 filter', other: `${count} filters` }),
  from: 'Vanaf',
  to: 'Tot en met',
  anyAnswer: 'Elk antwoord',
  yes: 'Ja',
  no: 'Nee',
  clear: 'Filter wissen',
  columns: 'Kolommen',
  none: 'Nog geen inzendingen',
  noneText: 'Wat bezoekers met dit formulier versturen, zie je hier.',
  noSpam: 'Geen vermoedelijke spam',
  noSpamText: 'Inzendingen die op spam lijken wachten hier, en wijzigen geen contact.',
  notFound: 'Geen inzending past hierbij',
  notFoundText: 'Probeer andere woorden, of een ander filter.',

  failed: 'Er ging iets mis',
  result: 'Resultaat',
  everyResult: 'Elke inzending',
  keep: 'Hoe lang inzendingen blijven',
  keepText:
    'Na deze tijd verwijdert het commando form:entry:clean-up de inzendingen van dit formulier definitief. Wat ze in contacten hebben gewijzigd, blijft. Vermoedelijke spam gaat uiterlijk na 30 dagen weg.',
  keepFor: 'Inzendingen verwijderen',
  keepAlways: 'Nooit',
  keepDays: (count) => plural('nl', count, { one: 'Na 1 dag', other: `Na ${count} dagen` }),
  keepDone: 'Hoe lang inzendingen blijven is opgeslagen',
  save: 'Opslaan',

  export: 'Exporteren',
  exportTitle: 'Inzendingen exporteren',
  exportText: (count, shown) =>
    plural('nl', count, {
      one: 'In het bestand staat de ene inzending die je nu in de lijst ziet.',
      other: `In het bestand staan de ${shown} inzendingen die je nu in de lijst ziet.`,
    }),
  exportHint:
    'In de tijdlijn van elk contact komt te staan dat je de antwoorden hebt geëxporteerd.',
  download: (count, shown) =>
    plural('nl', count, {
      one: '1 inzending downloaden',
      other: `${shown} inzendingen downloaden`,
    }),
  downloadReason: (count, shown) =>
    plural('nl', count, {
      one: '1 inzending te downloaden',
      other: `${shown} inzendingen te downloaden`,
    }),

  sentAt: 'Verstuurd',
  contact: 'Contact',
  noContact: 'Geen contact',
  otherContact: 'Een contact dat je niet kunt openen',
  address: 'IP-adres',
  noAnswer: 'Geen antwoord',
  hidden: 'Verborgen',
  hiddenText: 'Met jouw rol kun je gevoelige contactvelden niet zien.',
  goneQuestion: (name) => `${name}, niet meer in het formulier`,
  notKept: 'Dit antwoord past niet in het contactveld, dus het staat alleen hier.',
  whyNotKept: {
    unknown: 'Geen contact heeft dit ID, dus het is niet gebruikt.',
    shared: 'Meer dan één contact heeft dit ID, dus het is niet gebruikt.',
    'other-contact':
      'Dit is van een ander contact, dus het is niet gebruikt. Misschien zijn ze dezelfde persoon.',
  },

  entry: (when) => `Inzending van ${when}`,
  answers: 'Antwoorden',
  about: 'Over deze inzending',
  form: 'Formulier',
  page: 'Pagina',
  app: 'App',
  unknown: 'Niet bekend',
  agreedTo: (text) => `Akkoord met: ${text}`,
  wasTicked: 'Het vakje was vooraf aangevinkt.',
  whyNoContact: 'Deze inzending is van voordat elke inzending een contact kreeg.',
  problem: 'De antwoorden zijn niet naar een contact gegaan',
  problemText: 'Er ging iets mis in Vocator. In het log van de server staat wat.',
  suspected: 'Dit lijkt op spam',
  suspectedText: 'Er is geen contact door gewijzigd. Is het echt, kies dan Geen spam.',
  reasons: {
    trap: 'Een veld dat mensen niet zien, was ingevuld.',
    fast: 'Het formulier werd sneller verstuurd dan mensen het kunnen invullen.',
    many: 'Er kwamen in korte tijd veel inzendingen van hetzelfde IP-adres.',
    puzzle: 'De controle die elke browser doet, klopte niet.',
  },
  byPlugin: (check) => `Gevonden door de controle ${check}.`,
  notSpam: 'Geen spam',
  notSpamDone: 'De inzending is geen spam meer',
  notSpamTitle: 'Deze inzending is geen spam',
  notSpamText:
    'De inzending krijgt een contact, en wat het formulier na het versturen doet, gebeurt nu.',
  startsCampaigns: 'De campagnes van dit formulier starten',
  startsCampaignsHint: 'Zoals bij elke andere inzending.',
  endsSpam: 'De route voor vermoedelijke spam beëindigen',
  endsSpamHint: 'Anders gebeuren de stappen die daar nog komen toch.',
  deleteEntry: 'Inzending verwijderen',
  deleteQuestion: 'Deze inzending verwijderen?',
  deleteText:
    'De antwoorden verdwijnen definitief. Wat ze in een contact hebben gewijzigd, blijft. Een anoniem contact verdwijnt ook als dit de laatste inzending was, behalve met een notitie, een eigenaar of recente websitebezoeken.',
  deleted: 'De inzending is verwijderd',

  answersOf: 'Antwoorden van een formulier',
  answersOfHint:
    'Voor merge tags zoals {{entry:course}}. Kies een formulier om de antwoorden van een echte inzending te gebruiken.',
  examples: 'Voorbeelden',
  oneEntry: 'Inzending',
  oneEntryHint:
    'De nieuwste inzendingen staan bovenaan. Typ een woord uit een antwoord om een andere te vinden.',
  findEntry: 'Kies een inzending',
};

export const entryWords = { en, nl };
