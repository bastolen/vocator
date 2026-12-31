/**
 * Every word that the components bring along. To add a language, copy `en`, translate it and add
 * it to `words` at the end. TypeScript says what is still missing.
 */

/** Picks the form that goes with a number. English has two, Arabic has six. */
export function plural(
  language: string,
  count: number,
  forms: { other: string } & Partial<Record<Intl.LDMLPluralRule, string>>,
) {
  return forms[new Intl.PluralRules(language).select(count)] ?? forms.other;
}

const en = {
  back: 'Back',
  close: 'Close',
  loading: 'Loading',
  search: 'Search',
  searchIn: (label: string) => `Search in ${label}`,
  nothingFound: 'Nothing found',
  found: (count: number) => `${count} found`,
  remove: (name: string) => `Remove ${name}`,
  added: (name: string) => `${name} added`,
  removed: (name: string) => `${name} removed`,
  by: 'By',
  reason: 'Reason:',
  wholeText: 'Show the whole text',
  lessText: 'Show less',

  // Settings
  edit: 'Edit',
  editSetting: (name: string) => `Edit ${name}`,
  readOnly: 'Read-only',
  setInEnv: 'Set in .env as',

  // Menus and navigation
  skip: 'Go to the content',
  mainMenu: 'Main',
  more: 'More',
  moreWays: 'More ways',
  whatDoesItMean: (word: string) => `What does “${word}” mean?`,
  findAnything: 'Find anything',
  results: (count: number, shown: string) =>
    plural('en', count, { one: `${shown} result`, other: `${shown} results` }),
  chooseKey: 'Choose',
  fewerLetters: 'Nothing found. Try fewer letters.',
  open: 'Open',
  escapeKey: 'esc',
  done: 'done',

  // Fields
  choose: 'Choose',
  chooseSeveral: 'Choose one or more',
  chooseDay: 'Choose a day',
  clearDay: 'Clear',
  month: 'Month',
  year: 'Year',
  monthBefore: 'Month before',
  nextMonth: 'Next month',
  today: 'today',
  charactersLeft: (count: number, shown: string) =>
    plural('en', count, { one: `${shown} character left.`, other: `${shown} characters left.` }),
  showPassword: 'Show the password',
  hidePassword: 'Hide the password',
  passwordLength: (length: string, minimum: string) =>
    `${length} of at least ${minimum} characters. A short sentence is easy to remember.`,
  longEnough: (count: number, shown: string) =>
    plural('en', count, {
      one: `${shown} character. That is long enough.`,
      other: `${shown} characters. That is long enough.`,
    }),
  dropFile: 'Drop a file here, or',
  chooseFile: 'choose one',
  uploading: 'Uploading',
  almostDone: 'Almost done',
  pickColour: (label: string) => `${label}, pick a colour`,
  addMergeField: 'Add a merge tag',
  /** Goes back to the whole menu, from the part with this name. */
  backFrom: (part: string) => `Back from ${part}`,
  mergeFields: 'Merge tags',
  typeBar: 'Choose one, and then type what to use when it is empty.',
  unknownTag: (tag: string) =>
    `There is no merge tag ${tag}. Choose one from the list, or delete it.`,

  onLine: (line: string, problem: string) => `Line ${line}: ${problem}`,
  goToLine: (line: string) => `Go to line ${line}`,

  // Styling
  themeColors: 'Theme colors',
  customColor: 'Custom color',
  custom: 'Custom',
  noColor: 'None',
  area: 'Saturation and brightness',
  areaValue: (saturation: string, brightness: string) =>
    `Saturation ${saturation}, brightness ${brightness}`,
  brightness: 'Brightness',
  hue: 'Hue',
  hexCode: 'Hex code',
  hexWrong: 'Use six digits or letters from A to F, such as #1d6a5c.',
  customSize: 'Custom size',
  sides: { top: 'Top', bottom: 'Bottom', left: 'Left', right: 'Right' },
  sameSides: 'Same on all sides',
  width: 'Width',
  lineStyle: 'Style',
  lineStyles: { solid: 'Solid', dashed: 'Dashed', dotted: 'Dotted' },
  color: 'Color',
  optionsOf: (group: string) => `Options for ${group}`,
  reset: (name: string) => `Reset ${name}`,
  resetAll: 'Reset all',
  wasReset: (name: string) => `${name} reset`,

  // Forms
  thingsToChange: (count: number, shown: string) =>
    plural('en', count, {
      one: 'One thing needs a change',
      other: `${shown} things need a change`,
    }),
  changes: 'Changes',
  notSaved: 'Not saved yet',
  undoChanges: 'Undo changes',
  saveChanges: 'Save changes',
  saving: 'Saving',
  joins: { and: 'and', or: 'or', 'and not': 'and not' },
  changeJoin: (join: string) => `${join}, change how these rules go together`,
  removeFilter: (field: string) => `Remove the filter ${field}`,

  // Dialogs and news
  keepIt: 'Keep it',
  typeToGoOn: (word: string) => `Type ${word} to go on`,
  news: 'Notifications',

  // What a list or a form shows instead
  failedTitle: 'This could not be loaded',
  failedText: 'Check your connection and try again.',
  offlineTitle: 'Vocator cannot be reached',
  offlineText: 'It may be busy with an update, or your connection is gone. Try again in a moment.',
  tryAgain: 'Try again',
  noAccessTitle: 'You cannot open this',
  noAccessText: 'Ask someone who manages Vocator to give you access.',
  emptyTitle: 'Nothing here yet',

  // Lists, numbers and charts
  selectAll: 'Select all',
  select: (name: string) => `Select ${name}`,
  clearSelection: 'Clear the selection',
  pages: 'Pages',
  pageBefore: 'Page before',
  nextPage: 'Next page',
  range: (from: string, to: string, total: string) => `${from} to ${to} of ${total}`,
  outOf: (part: string, total: string) => `${part} of ${total}`,
  outOfLimit: (limit: string) => `of ${limit}`,
  copy: 'Copy',
  copied: 'Copied',
  showNumbers: 'Show the numbers',
  moment: 'When',
  activeWeeks: (active: number, weeks: number) => `Active in ${active} of the last ${weeks} weeks`,
  waiting: (count: string) => `${count} waiting`,

  // Settings
  theme: 'Theme',
  menu: 'Menu',
  likeDevice: 'Like my device',
  light: 'Light',
  dark: 'Dark',
  language: 'Language',
};

export type Words = typeof en;

const nl: Words = {
  back: 'Terug',
  close: 'Sluiten',
  loading: 'Laden',
  search: 'Zoeken',
  searchIn: (label) => `Zoeken in ${label}`,
  nothingFound: 'Niets gevonden',
  found: (count) => `${count} gevonden`,
  remove: (name) => `${name} verwijderen`,
  added: (name) => `${name} toegevoegd`,
  removed: (name) => `${name} verwijderd`,
  by: 'Door',
  reason: 'Reden:',
  wholeText: 'Hele tekst tonen',
  lessText: 'Minder tonen',

  edit: 'Bewerken',
  editSetting: (name) => `${name} bewerken`,
  readOnly: 'Alleen lezen',
  setInEnv: 'Ingesteld in .env als',

  skip: 'Naar de inhoud',
  mainMenu: 'Hoofdmenu',
  more: 'Meer',
  moreWays: 'Meer manieren',
  whatDoesItMean: (word) => `Wat betekent “${word}”?`,
  findAnything: 'Alles doorzoeken',
  results: (count, shown) =>
    plural('nl', count, { one: `${shown} resultaat`, other: `${shown} resultaten` }),
  chooseKey: 'Kiezen',
  fewerLetters: 'Niets gevonden. Probeer minder letters.',
  open: 'Openen',
  escapeKey: 'esc',
  done: 'klaar',

  choose: 'Kies',
  chooseSeveral: 'Kies er een of meer',
  chooseDay: 'Kies een dag',
  clearDay: 'Wissen',
  month: 'Maand',
  year: 'Jaar',
  monthBefore: 'Vorige maand',
  nextMonth: 'Volgende maand',
  today: 'vandaag',
  charactersLeft: (count, shown) =>
    plural('nl', count, { one: `Nog ${shown} teken over.`, other: `Nog ${shown} tekens over.` }),
  showPassword: 'Wachtwoord tonen',
  hidePassword: 'Wachtwoord verbergen',
  passwordLength: (length, minimum) =>
    `${length} van minstens ${minimum} tekens. Een korte zin is makkelijk te onthouden.`,
  longEnough: (count, shown) =>
    plural('nl', count, {
      one: `${shown} teken. Dat is lang genoeg.`,
      other: `${shown} tekens. Dat is lang genoeg.`,
    }),
  dropFile: 'Sleep een bestand hierheen, of',
  chooseFile: 'kies er een',
  uploading: 'Uploaden',
  almostDone: 'Bijna klaar',
  pickColour: (label) => `${label}, kies een kleur`,
  addMergeField: 'Merge tag toevoegen',
  backFrom: (part) => `Terug uit ${part}`,
  mergeFields: 'Merge tags',
  typeBar: 'Kies er een, en typ dan wat er komt als het leeg is.',
  unknownTag: (tag) => `Er is geen merge tag ${tag}. Kies er een uit de lijst, of verwijder het.`,
  onLine: (line, problem) => `Regel ${line}: ${problem}`,
  goToLine: (line) => `Naar regel ${line}`,

  themeColors: 'Themakleuren',
  customColor: 'Eigen kleur',
  custom: 'Eigen',
  noColor: 'Geen',
  area: 'Verzadiging en helderheid',
  areaValue: (saturation, brightness) => `Verzadiging ${saturation}, helderheid ${brightness}`,
  brightness: 'Helderheid',
  hue: 'Kleurtoon',
  hexCode: 'Hexcode',
  hexWrong: 'Gebruik zes cijfers of letters van A tot en met F, zoals #1d6a5c.',
  customSize: 'Eigen grootte',
  sides: { top: 'Boven', bottom: 'Onder', left: 'Links', right: 'Rechts' },
  sameSides: 'Gelijk aan alle kanten',
  width: 'Breedte',
  lineStyle: 'Stijl',
  lineStyles: { solid: 'Effen', dashed: 'Gestreept', dotted: 'Gestippeld' },
  color: 'Kleur',
  optionsOf: (group) => `Opties voor ${group}`,
  reset: (name) => `${name} herstellen`,
  resetAll: 'Alles herstellen',
  wasReset: (name) => `${name} hersteld`,

  thingsToChange: (count, shown) =>
    plural('nl', count, { one: 'Pas nog één ding aan', other: `Pas nog ${shown} dingen aan` }),
  changes: 'Wijzigingen',
  notSaved: 'Nog niet opgeslagen',
  undoChanges: 'Wijzigingen ongedaan maken',
  saveChanges: 'Wijzigingen opslaan',
  saving: 'Opslaan',
  joins: { and: 'en', or: 'of', 'and not': 'en niet' },
  changeJoin: (join) => `${join}, wijzig hoe deze regels samengaan`,
  removeFilter: (field) => `Filter ${field} verwijderen`,

  keepIt: 'Behouden',
  typeToGoOn: (word) => `Typ ${word} om door te gaan`,
  news: 'Meldingen',

  failedTitle: 'Dit kon niet worden geladen',
  failedText: 'Controleer je verbinding en probeer het opnieuw.',
  offlineTitle: 'Vocator is niet bereikbaar',
  offlineText:
    'Misschien is er net een update bezig, of je verbinding is weg. Probeer het zo opnieuw.',
  tryAgain: 'Opnieuw proberen',
  noAccessTitle: 'Je kunt dit niet openen',
  noAccessText: 'Vraag iemand die Vocator beheert om je toegang te geven.',
  emptyTitle: 'Hier is nog niets',

  selectAll: 'Alles selecteren',
  select: (name) => `${name} selecteren`,
  clearSelection: 'Selectie wissen',
  pages: 'Pagina’s',
  pageBefore: 'Vorige pagina',
  nextPage: 'Volgende pagina',
  range: (from, to, total) => `${from} tot en met ${to} van ${total}`,
  outOf: (part, total) => `${part} van ${total}`,
  outOfLimit: (limit) => `van ${limit}`,
  copy: 'Kopiëren',
  copied: 'Gekopieerd',
  showNumbers: 'Toon de getallen',
  moment: 'Wanneer',
  activeWeeks: (active, weeks) => `Actief in ${active} van de laatste ${weeks} weken`,
  waiting: (count) => `${count} wachten`,

  theme: 'Thema',
  menu: 'Menu',
  likeDevice: 'Zoals mijn apparaat',
  light: 'Licht',
  dark: 'Donker',
  language: 'Taal',
};

export const words: { en: Words; [language: string]: Words } = { en, nl };

/** What people can choose from, each in its own language. */
export const languages = [
  { id: 'en', name: 'English' },
  { id: 'nl', name: 'Nederlands' },
];
