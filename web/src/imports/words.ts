import { plural } from '@vocator/ui-kit'

const people =
  (language: 'en' | 'nl', one: string, other: string) => (count: number, shown: string) =>
    plural(language, count, { one, other: other.replace('#', shown) })

const en = {
  import: 'Import',
  title: 'Import contacts',
  intro:
    'Add people from a CSV file, or update the ones that are there. Every spreadsheet can make one.',
  steps: ['Choose a file', 'Match the columns', 'Check', 'Import'],
  file: 'CSV file',
  fileHint: 'At most 50 MB. Vocator does not keep the file.',
  from: 'Or get them from',
  fromPlugin: (title: string, plugin: string) => `${title} (${plugin})`,

  earlier: 'Imports',
  by: (when: string, who: string) => `${when}, by ${who}`,
  status: {
    ready: 'Not started',
    checking: 'Checking',
    checked: 'Ready to import',
    running: 'Importing',
    stopped: 'Stopped',
    done: 'Done',
  },

  match: 'Match the columns',
  matchIntro: 'Choose where each column goes. Empty cells never erase what is there already.',
  column: (place: string) => `Column ${place}`,
  goesTo: (column: string) => `${column} goes to`,
  noExample: 'Empty in the first rows',
  leaveOut: 'Leave out',
  vocatorId: 'Vocator ID',
  vocatorIdHint:
    'The Vocator ID decides which contact is updated, so you can also change email addresses. A row with an ID that no contact has is skipped. Without an ID in the row, Vocator looks in the usual way.',
  newField: 'New field…',
  hasTitles: 'The first row has the titles of the columns',
  dates: 'Dates in this file',
  datesHint: 'Such as the last day of the year.',
  options: 'What to do',
  mode: 'Who to import',
  modes: {
    both: 'New people and existing contacts',
    add: 'Only new people',
    update: 'Only existing contacts',
  },
  modeDetails: {
    both: 'Adds new people, and updates the contacts that are there already.',
    add: 'Skips everyone who is there already.',
    update: 'Skips everyone who is not there yet.',
  },
  modeHint:
    'The external ID, unique fields, the email address and your duplicate rules decide who is the same person.',
  tags: 'Tags for everyone',
  tagsHint: 'Press Enter after each one.',
  check: 'Check',
  forget: 'Cancel import',
  noPerson:
    'Choose the column with the email address, external ID or Vocator ID. New people need one of the first two.',
  noColumns: 'Choose where at least one column goes.',

  checking: 'Checking the file',
  checkingText: 'Nothing changes yet.',
  running: 'Importing',
  runningText: 'You can leave this page. The import goes on.',
  rows: 'rows',
  stop: 'Stop',

  checkTitle: 'This will happen',
  checkText: 'Nothing changed yet.',
  resultTitle: 'This happened',
  added: 'New',
  updated: 'Updated',
  same: 'Already up to date',
  duplicates: 'Possible duplicates',
  duplicatesText: (count: string) => `${count}. You can merge them afterwards.`,
  skipped: 'Skipped',
  changeColumns: 'Change the columns',
  start: people('en', 'Import 1 contact', 'Import # contacts'),
  nothingToDo: 'There is nothing to import. Change the columns, or choose another file.',

  /** For a colleague who only looks. */
  notStarted: 'This import did not start yet.',
  onlyOwner: (who: string) => `Only ${who} or an administrator can go on with it.`,

  stopped: 'The import stopped.',
  stoppedText: 'What was imported stays.',
  goOn: 'Go on',
  leaveRest: 'Leave out the rest',
  waits: (hours: string) => `The rows wait for ${hours} hours, and then Vocator deletes them.`,

  why: 'Why rows are skipped',
  reasonRows: (count: number, shown: string, rows: string) =>
    plural('en', count, { one: `Row ${rows}`, other: `${shown} rows, such as ${rows}` }),
  skippedRows: 'Skipped rows',
  skippedText: (days: string) =>
    `The numbers are those of the rows in the file. Vocator deletes this list after ${days} days.`,
  row: 'Row',
  person: 'Who',
  reason: 'Why',
  showMore: 'Show more',
  see: 'See all imported contacts',
  seeAdded: 'See only the new ones',
  seeDuplicates: 'See which ones',
  pairsText:
    'Contacts that look like the same person since this import. Merge them, or leave them as they are.',
  contacts: 'Contacts',
  whatIsSame: 'What is the same',
  mergePair: (row: string, one: string, other: string) => `Merge ${one} and ${other}, row ${row}`,
  comparePair: (row: string, one: string, other: string) =>
    `Compare ${one} and ${other}, row ${row}`,
  pairStates: {
    open: '',
    merged: 'Merged',
    different: 'Marked as different',
    changed: 'Not the same any more',
    deleted: 'Deleted',
  },
  deletedContact: 'Deleted contact',
  pairsHidden: 'You only see the pairs of contacts that your role lets you see.',
  another: 'Import another file',
  badEmail: 'This is not a valid email address',
  /** With the field that it is about, or nothing. */
  reasons: {
    'check-input': 'This does not fit in the field',
    'field-value': 'This does not fit in the field',
    'field-required': 'This field is required',
    'contact-not-known': 'No email address or external ID',
    'contact-email-taken': 'Another contact has this email address',
    'external-id-taken': 'Another contact has this external ID',
    'import-there-already': 'Is there already',
    'import-not-there': 'Is not there yet',
    'import-unclear': 'Several contacts can be meant',
    'import-not-yours': 'You may not change this contact',
    'import-id-unknown': 'No contact has this Vocator ID',
    'import-id-twice': 'Another row changes the same contact',
    'external-id-shared': 'Several contacts have this external ID, so merge them first',
    'import-failed': 'Something went wrong with this row',
  } as Record<string, string>,
  aboutField: (field: string, reason: string) =>
    `${field}: ${reason[0]!.toLowerCase()}${reason.slice(1)}`,

  /** Above the list of contacts. */
  filter: 'Import',
  filterAdded: (name: string) => `${name}, new`,
  gone: 'This import does not exist any more',
  goneText: 'Someone cancelled it, or nobody finished it in time.',
}

const nl: typeof en = {
  import: 'Importeren',
  title: 'Contacten importeren',
  intro:
    'Voeg mensen toe uit een CSV-bestand, of werk bestaande contacten bij. Elk spreadsheetprogramma kan zo’n bestand maken.',
  steps: ['Bestand kiezen', 'Kolommen koppelen', 'Controleren', 'Importeren'],
  file: 'CSV-bestand',
  fileHint: 'Maximaal 50 MB. Vocator bewaart het bestand niet.',
  from: 'Of haal ze uit',
  fromPlugin: (title, plugin) => `${title} (${plugin})`,

  earlier: 'Imports',
  by: (when, who) => `${when}, door ${who}`,
  status: {
    ready: 'Niet gestart',
    checking: 'Wordt gecontroleerd',
    checked: 'Klaar om te importeren',
    running: 'Wordt geïmporteerd',
    stopped: 'Gestopt',
    done: 'Klaar',
  },

  match: 'Kolommen koppelen',
  matchIntro: 'Kies waar elke kolom heen gaat. Lege cellen wissen nooit wat er al staat.',
  column: (place) => `Kolom ${place}`,
  goesTo: (column) => `${column} gaat naar`,
  noExample: 'Leeg in de eerste rijen',
  leaveOut: 'Weglaten',
  vocatorId: 'Vocator-ID',
  vocatorIdHint:
    'Het Vocator-ID bepaalt welk contact wordt bijgewerkt, dus je kunt ook e-mailadressen wijzigen. Een rij met een ID dat geen contact heeft, wordt overgeslagen. Staat er geen ID in de rij, dan zoekt Vocator op de gewone manier.',
  newField: 'Nieuw veld…',
  hasTitles: 'De eerste rij heeft de titels van de kolommen',
  dates: 'Datums in dit bestand',
  datesHint: 'Zoals de laatste dag van het jaar.',
  options: 'Wat er moet gebeuren',
  mode: 'Wie importeren',
  modes: {
    both: 'Nieuwe mensen en bestaande contacten',
    add: 'Alleen nieuwe mensen',
    update: 'Alleen bestaande contacten',
  },
  modeDetails: {
    both: 'Voegt nieuwe mensen toe en werkt de contacten bij die er al zijn.',
    add: 'Slaat iedereen over die er al is.',
    update: 'Slaat iedereen over die er nog niet is.',
  },
  modeHint:
    'Het externe ID, unieke velden, het e-mailadres en je regels voor dubbele contacten bepalen wie dezelfde persoon is.',
  tags: 'Tags voor iedereen',
  tagsHint: 'Druk na elke tag op Enter.',
  check: 'Controleren',
  forget: 'Import annuleren',
  noPerson:
    'Kies de kolom met het e-mailadres, externe ID of Vocator-ID. Nieuwe mensen hebben een van de eerste twee nodig.',
  noColumns: 'Kies waar minstens één kolom heen gaat.',

  checking: 'Het bestand wordt gecontroleerd',
  checkingText: 'Er verandert nog niets.',
  running: 'Bezig met importeren',
  runningText: 'Je kunt deze pagina verlaten. De import gaat door.',
  rows: 'rijen',
  stop: 'Stoppen',

  checkTitle: 'Dit gaat er gebeuren',
  checkText: 'Er is nog niets veranderd.',
  resultTitle: 'Dit is er gebeurd',
  added: 'Nieuw',
  updated: 'Bijgewerkt',
  same: 'Niets veranderd',
  duplicates: 'Mogelijk dubbel',
  duplicatesText: (count) => `${count}. Je kunt ze daarna samenvoegen.`,
  skipped: 'Overgeslagen',
  changeColumns: 'Kolommen wijzigen',
  start: people('nl', '1 contact importeren', '# contacten importeren'),
  nothingToDo: 'Er is niets om te importeren. Wijzig de kolommen of kies een ander bestand.',

  notStarted: 'Deze import is nog niet gestart.',
  onlyOwner: (who) => `Alleen ${who} of een beheerder kan ermee verdergaan.`,

  stopped: 'De import is gestopt.',
  stoppedText: 'Wat al geïmporteerd is, blijft.',
  goOn: 'Doorgaan',
  leaveRest: 'De rest weglaten',
  waits: (hours) => `De rijen wachten ${hours} uur, en daarna verwijdert Vocator ze.`,

  why: 'Waarom rijen worden overgeslagen',
  reasonRows: (count, shown, rows) =>
    plural('nl', count, { one: `Rij ${rows}`, other: `${shown} rijen, zoals ${rows}` }),
  skippedRows: 'Overgeslagen rijen',
  skippedText: (days) =>
    `De nummers zijn die van de rijen in het bestand. Vocator verwijdert deze lijst na ${days} dagen.`,
  row: 'Rij',
  person: 'Wie',
  reason: 'Waarom',
  showMore: 'Meer tonen',
  see: 'Alle geïmporteerde contacten bekijken',
  seeAdded: 'Alleen de nieuwe bekijken',
  seeDuplicates: 'Bekijk welke',
  pairsText:
    'Contacten die sinds deze import op dezelfde persoon lijken. Voeg ze samen, of laat ze zoals ze zijn.',
  contacts: 'Contacten',
  whatIsSame: 'Wat hetzelfde is',
  mergePair: (row, one, other) => `${one} en ${other} samenvoegen, rij ${row}`,
  comparePair: (row, one, other) => `${one} en ${other} vergelijken, rij ${row}`,
  pairStates: {
    open: '',
    merged: 'Samengevoegd',
    different: 'Gemarkeerd als verschillend',
    changed: 'Niet meer hetzelfde',
    deleted: 'Verwijderd',
  },
  deletedContact: 'Verwijderd contact',
  pairsHidden: 'Je ziet alleen de paren van contacten die je met je rol mag zien.',
  another: 'Nog een bestand importeren',
  badEmail: 'Dit is geen geldig e-mailadres',
  reasons: {
    'check-input': 'Dit past niet in het veld',
    'field-value': 'Dit past niet in het veld',
    'field-required': 'Dit veld is verplicht',
    'contact-not-known': 'Geen e-mailadres of extern ID',
    'contact-email-taken': 'Een ander contact heeft dit e-mailadres',
    'external-id-taken': 'Een ander contact heeft dit externe ID',
    'import-there-already': 'Is er al',
    'import-not-there': 'Is er nog niet',
    'import-unclear': 'Er kunnen meerdere contacten bedoeld zijn',
    'import-not-yours': 'Je mag dit contact niet wijzigen',
    'import-id-unknown': 'Geen contact heeft dit Vocator-ID',
    'import-id-twice': 'Een andere rij wijzigt hetzelfde contact',
    'external-id-shared': 'Meerdere contacten hebben dit externe ID, dus voeg ze eerst samen',
    'import-failed': 'Er ging iets mis met deze rij',
  },
  aboutField: (field, reason) => `${field}: ${reason[0]!.toLowerCase()}${reason.slice(1)}`,

  filter: 'Import',
  filterAdded: (name) => `${name}, nieuw`,
  gone: 'Deze import bestaat niet meer',
  goneText: 'Iemand heeft de import geannuleerd, of niemand heeft hem op tijd afgemaakt.',
}

export const importWords = { en, nl }
