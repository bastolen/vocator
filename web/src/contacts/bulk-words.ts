import { plural } from '@vocator/ui-kit';

const contactsEn = (count: number, shown: string) =>
  plural('en', count, { one: '1 contact', other: `${shown} contacts` });
const contactsNl = (count: number, shown: string) =>
  plural('nl', count, { one: '1 contact', other: `${shown} contacten` });

const en = {
  select: 'Select',
  wholePage: 'Everyone on this page',
  selected: (count: number, shown: string) => `${contactsEn(count, shown)} selected`,
  allSelected: (count: number, shown: string) =>
    plural('en', count, {
      one: 'The only contact is selected',
      other: `All ${shown} contacts selected`,
    }),
  pageSelected: (count: number, shown: string) =>
    plural('en', count, {
      one: 'The contact on this page is selected.',
      other: `All ${shown} contacts on this page are selected.`,
    }),
  selectAll: (count: number, shown: string) => `Select all ${contactsEn(count, shown)}`,
  tags: 'Tags',
  owner: 'Owner',
  more: 'More',
  delete: 'Delete',

  tagsTitle: 'Change tags',
  addTags: 'Add tags',
  removeTags: 'Remove tags',
  tagsNeeded: 'Add or remove at least one tag.',
  ownerTitle: 'Change the owner',
  newOwner: 'New owner',
  chooseOwner: 'Choose a colleague',
  ownerNeeded: 'Choose who the new owner is.',
  counting: 'Counting the contacts…',
  about: (count: number, shown: string) => `This is for ${contactsEn(count, shown)}.`,
  notAll: (count: number, shown: string) =>
    plural('en', count, {
      one: 'Your role does not let you do this with 1 contact that you selected.',
      other: `Your role does not let you do this with ${shown} contacts that you selected.`,
    }),
  nobody: 'Your role does not let you do this with the contacts that you selected.',
  change: (count: number, shown: string) => `Change ${contactsEn(count, shown)}`,
  start: 'Start',

  deleteTitle: (count: number, shown: string) => `Delete ${contactsEn(count, shown)}?`,
  deleteText:
    'All details of these people are deleted for good, also for your colleagues. This cannot be undone.',
  deleteAction: (count: number, shown: string) => `Delete ${contactsEn(count, shown)}`,
  reason: (count: number, shown: string) => `delete ${contactsEn(count, shown)}`,

  changing: (count: number, shown: string) => `Changing ${contactsEn(count, shown)}`,
  deleting: (count: number, shown: string) => `Deleting ${contactsEn(count, shown)}`,
  adding: (count: number, shown: string) => `Adding ${contactsEn(count, shown)} to a campaign`,
  goesOn: 'This also goes on when you leave this page.',
  stop: 'Stop',
  changed: (count: number, shown: string) => `${contactsEn(count, shown)} changed`,
  deleted: (count: number, shown: string) => `${contactsEn(count, shown)} deleted`,
  started: (count: number, shown: string) =>
    plural('en', count, {
      one: '1 contact starts the campaign',
      other: `${shown} contacts start the campaign`,
    }),
  nobodyAdded: 'Nobody starts, because they are in this campaign or went through it before',
  nothingChanged: 'Nothing changed, because it was like this already',
  stopped: (done: string) => `Stopped: ${done}`,
  failed: (done: string) => `Something went wrong, so it stopped: ${done}`,
};

const nl: typeof en = {
  select: 'Selecteren',
  wholePage: 'Iedereen op deze pagina',
  selected: (count, shown) => `${contactsNl(count, shown)} geselecteerd`,
  allSelected: (count, shown) =>
    plural('nl', count, {
      one: 'Het enige contact is geselecteerd',
      other: `Alle ${shown} contacten geselecteerd`,
    }),
  pageSelected: (count, shown) =>
    plural('nl', count, {
      one: 'Het contact op deze pagina is geselecteerd.',
      other: `Alle ${shown} contacten op deze pagina zijn geselecteerd.`,
    }),
  selectAll: (count, shown) =>
    plural('nl', count, {
      one: 'Het enige contact selecteren',
      other: `Alle ${shown} contacten selecteren`,
    }),
  tags: 'Tags',
  owner: 'Eigenaar',
  more: 'Meer',
  delete: 'Verwijderen',

  tagsTitle: 'Tags wijzigen',
  addTags: 'Tags toevoegen',
  removeTags: 'Tags weghalen',
  tagsNeeded: 'Voeg minstens één tag toe of haal er een weg.',
  ownerTitle: 'Eigenaar wijzigen',
  newOwner: 'Nieuwe eigenaar',
  chooseOwner: 'Kies een collega',
  ownerNeeded: 'Kies wie de nieuwe eigenaar is.',
  counting: 'De contacten worden geteld…',
  about: (count, shown) => `Dit geldt voor ${contactsNl(count, shown)}.`,
  notAll: (count, shown) =>
    plural('nl', count, {
      one: 'Je rol laat je dit niet doen met 1 contact dat je selecteerde.',
      other: `Je rol laat je dit niet doen met ${shown} contacten die je selecteerde.`,
    }),
  nobody: 'Je rol laat je dit niet doen met de contacten die je selecteerde.',
  change: (count, shown) => `${contactsNl(count, shown)} wijzigen`,
  start: 'Starten',

  deleteTitle: (count, shown) => `${contactsNl(count, shown)} verwijderen?`,
  deleteText:
    'Alle gegevens van deze mensen worden definitief verwijderd, ook voor je collega’s. Je kunt dit niet ongedaan maken.',
  deleteAction: (count, shown) => `${contactsNl(count, shown)} verwijderen`,
  reason: (count, shown) => `${contactsNl(count, shown)} te verwijderen`,

  changing: (count, shown) => `Bezig met ${contactsNl(count, shown)} wijzigen`,
  deleting: (count, shown) => `Bezig met ${contactsNl(count, shown)} verwijderen`,
  adding: (count, shown) => `Bezig met ${contactsNl(count, shown)} aan een campagne toevoegen`,
  goesOn: 'Dit gaat ook door als je deze pagina verlaat.',
  stop: 'Stoppen',
  changed: (count, shown) => `${contactsNl(count, shown)} gewijzigd`,
  deleted: (count, shown) => `${contactsNl(count, shown)} verwijderd`,
  started: (count, shown) =>
    plural('nl', count, {
      one: '1 contact begint aan de campagne',
      other: `${shown} contacten beginnen aan de campagne`,
    }),
  nobodyAdded: 'Niemand begint, want ze zitten in deze campagne of hebben die al doorlopen',
  nothingChanged: 'Niets gewijzigd, want het was al zo',
  stopped: (done) => `Gestopt: ${done}`,
  failed: (done) => `Er ging iets mis, dus het is gestopt: ${done}`,
};

export const bulkWords = { en, nl };
