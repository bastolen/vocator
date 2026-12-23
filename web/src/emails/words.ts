import type { Problem } from '../../../server/src/email-content.ts'

const en = {
  intro: 'Write an email once, and publish a new version when something changes.',
  newEmail: 'New email',
  makeEmail: 'Make email',
  name: 'Name',
  nameHint: 'Only people who work in this Vocator see it.',
  nameEmpty: 'Give the email a name.',
  noEmails: 'No emails yet',
  noEmailsText: 'You will see your emails here.',
  state: 'State',
  lastChanged: 'Last changed',
  by: (moment: string, name: string) => `${moment}, by ${name}`,
  copy: 'Make a copy',
  copyOf: (name: string) => `Copy of ${name}`,
  copied: (name: string) => `${name} is ready to change`,
  deleteEmail: 'Delete email',
  deleteText: 'The draft and every version go away. This cannot be undone.',

  // The draft and its versions
  parts: 'Parts of this email',
  details: 'Details',
  editor: 'Editor',
  preview: 'Preview',
  versions: 'Versions',
  draft: 'Draft',
  version: (number: string) => `Version ${number}`,
  notPublished: 'Not published yet',
  isPublished: (number: string) => `Version ${number} is published`,
  changedSince: (number: string) => `Changed since version ${number}`,

  // Saving
  saved: 'The draft is saved',
  saving: 'Saving the draft',
  notSaved: 'The draft is not saved.',
  noConnection: 'Vocator cannot be reached. We keep trying, so leave this page open.',
  otherChange: 'This draft was changed somewhere else.',
  changedByOther: (name: string) =>
    `${name} changed it while you were writing. Your last changes are not saved. Which one do you want to keep?`,
  changedByYou:
    'You changed it in another tab or on another device. The last changes here are not saved. Which one do you want to keep?',
  someone: 'Someone',
  keepMine: 'Keep what is here',
  takeTheirs: 'Use the other one',
  leftUnsaved: (name: string) => `Your last changes to ${name} are not saved`,
  goBack: 'Go back to it',

  // Writing
  subject: 'Subject',
  previewLine: 'Preview text',
  previewLineHint: 'The inbox shows it after the subject.',
  blocks: 'Content',
  blocksEmpty: 'There is nothing in this email yet.',
  addBlock: 'Add a block',
  kinds: {
    heading: 'Heading',
    text: 'Text',
    button: 'Button',
    line: 'Divider',
  },
  howToMove: 'Drag a block to move it. With the keyboard, use Alt and the arrow keys.',
  writeHere: {
    heading: 'Write a heading',
    text: 'Write your text',
    button: 'Button',
  },
  toolsOf: (block: string) => `Tools: ${block}`,
  settings: 'Settings',
  chooseBlock: 'Choose a block to see its settings here.',
  noSettings: 'This block has no settings.',
  move: 'Move',
  up: 'Move up',
  down: 'Move down',
  copyBlock: 'Duplicate',
  remove: 'Delete',
  bold: 'Bold',
  italic: 'Italic',
  linkInText: 'Link',
  linkTo: 'URL',
  badLink: 'Give a full address, such as https://example.com',
  saveLink: 'Save link',
  removeLink: 'Remove link',
  align: 'Text align',
  alignButton: 'Align',
  aligns: { left: 'Align left', center: 'Align center', right: 'Align right' },
  headingLevel: 'Heading level',
  fullWidth: 'Full width',
  heading: (level: number) => `Heading ${level}`,
  link: 'Link',
  linkHint: 'Starts with https://, mailto: or tel:',
  blockAt: (kind: string, place: string) => `${place}. ${kind}`,
  movedTo: (kind: string, place: string, count: string) => `${kind}, now ${place} of ${count}`,
  blockRemoved: (kind: string) => `${kind} is deleted`,
  undo: 'Undo',
  redo: 'Redo',
  undone: 'The last change is undone',
  redone: 'The change is back',

  // What has to change before publishing
  problem: ({ at, problem }: Problem, block?: string) =>
    at === 'subject'
      ? 'Write a subject.'
      : at === 'blocks'
        ? 'Add at least one block.'
        : problem === 'link'
          ? `${block}: give a full address, such as https://example.com`
          : `${block}: write something, or delete it.`,

  // Publishing
  publish: 'Publish',
  publishTitle: (number: string) => `Publish version ${number}`,
  publishText: 'A version never changes. You can go on with the draft after this.',
  whatIsNew: 'What is new',
  whatIsNewHint: 'If you want to, for whoever looks at the versions later.',
  published: (number: string) => `Version ${number} is published`,
  nothingNew: 'Nothing has changed since the last version',

  // Versions
  noVersions: 'No versions yet',
  noVersionsText: 'Publish the draft to make the first one.',
  open: 'Open',
  compare: 'Compare',
  compareTitle: 'Compare versions',
  compareWithDraft: 'Compare with the draft',
  one: 'One version',
  other: 'The other version',
  putBack: 'Put back as the draft',
  putBackTitle: (number: string) => `Put back version ${number}?`,
  putBackText: (number: string) =>
    `The draft becomes the same as version ${number}. What you changed in the draft since the last version is lost. All versions stay.`,
  putBackDone: (number: string) => `The draft is now the same as version ${number}`,

  // The preview
  shown: 'Which one',
  width: 'Width',
  computer: 'Computer',
  phone: 'Phone',
  previewOf: (what: string) => `Preview of ${what.toLowerCase()}`,
  copyHtml: 'Copy the HTML',
  htmlCopied: 'The HTML is copied',
  htmlOf: 'The finished HTML',

  // A test
  sendTest: 'Send a test',
  testText: 'The subject starts with [Test].',
  sendTo: 'Send it to',
  sendIt: 'Send',
  testSent: (email: string) => `The test is sent to ${email}`,
  cannotTest:
    'Vocator cannot send email yet. An administrator can set that up under Settings, Email.',
}

const nl: typeof en = {
  intro: 'Schrijf een e-mail één keer, en publiceer een nieuwe versie als er iets verandert.',
  newEmail: 'Nieuwe e-mail',
  makeEmail: 'E-mail maken',
  name: 'Naam',
  nameHint: 'Alleen mensen die in deze Vocator werken zien deze naam.',
  nameEmpty: 'Geef de e-mail een naam.',
  noEmails: 'Nog geen e-mails',
  noEmailsText: 'Je ziet je e-mails hier.',
  state: 'Status',
  lastChanged: 'Laatst gewijzigd',
  by: (moment, name) => `${moment}, door ${name}`,
  copy: 'Kopie maken',
  copyOf: (name) => `Kopie van ${name}`,
  copied: (name) => `Je kunt ${name} nu wijzigen`,
  deleteEmail: 'E-mail verwijderen',
  deleteText: 'Het concept en alle versies verdwijnen. Je kunt dit niet ongedaan maken.',

  parts: 'Onderdelen van deze e-mail',
  details: 'Gegevens',
  editor: 'Editor',
  preview: 'Voorbeeld',
  versions: 'Versies',
  draft: 'Concept',
  version: (number) => `Versie ${number}`,
  notPublished: 'Nog niet gepubliceerd',
  isPublished: (number) => `Versie ${number} is gepubliceerd`,
  changedSince: (number) => `Gewijzigd sinds versie ${number}`,

  saved: 'Het concept is opgeslagen',
  saving: 'Het concept wordt opgeslagen',
  notSaved: 'Het concept is niet opgeslagen.',
  noConnection:
    'Vocator is niet bereikbaar. We blijven het proberen, dus laat deze pagina open staan.',
  otherChange: 'Dit concept is ergens anders gewijzigd.',
  changedByOther: (name) =>
    `${name} heeft het gewijzigd terwijl jij aan het schrijven was. Jouw laatste wijzigingen zijn niet opgeslagen. Wat wil je houden?`,
  changedByYou:
    'Je hebt het gewijzigd in een ander tabblad of op een ander apparaat. De laatste wijzigingen hier zijn niet opgeslagen. Wat wil je houden?',
  someone: 'Iemand',
  keepMine: 'Houden wat hier staat',
  takeTheirs: 'De andere gebruiken',
  leftUnsaved: (name) => `Je laatste wijzigingen in ${name} zijn niet opgeslagen`,
  goBack: 'Ga terug',

  subject: 'Onderwerp',
  previewLine: 'Voorbeeldtekst',
  previewLineHint: 'De inbox toont deze tekst na het onderwerp.',
  blocks: 'Inhoud',
  blocksEmpty: 'Er staat nog niets in deze e-mail.',
  addBlock: 'Blok toevoegen',
  kinds: {
    heading: 'Kop',
    text: 'Tekst',
    button: 'Knop',
    line: 'Scheidingslijn',
  },
  howToMove:
    'Sleep een blok om het te verplaatsen. Met het toetsenbord gebruik je Alt en de pijltjestoetsen.',
  writeHere: {
    heading: 'Schrijf een kop',
    text: 'Schrijf je tekst',
    button: 'Knop',
  },
  toolsOf: (block) => `Gereedschap: ${block}`,
  settings: 'Instellingen',
  fullWidth: 'Volledige breedte',
  chooseBlock: 'Kies een blok om de instellingen hier te zien.',
  noSettings: 'Dit blok heeft geen instellingen.',
  move: 'Verplaatsen',
  up: 'Omhoog verplaatsen',
  down: 'Omlaag verplaatsen',
  copyBlock: 'Dupliceren',
  remove: 'Verwijderen',
  bold: 'Vet',
  italic: 'Cursief',
  linkInText: 'Link',
  linkTo: 'URL',
  badLink: 'Geef een volledig adres, zoals https://example.com',
  saveLink: 'Link opslaan',
  removeLink: 'Link verwijderen',
  align: 'Tekst uitlijnen',
  alignButton: 'Uitlijnen',
  aligns: { left: 'Links uitlijnen', center: 'Centreren', right: 'Rechts uitlijnen' },
  headingLevel: 'Kopniveau',
  heading: (level) => `Kop ${level}`,
  link: 'Link',
  linkHint: 'Begint met https://, mailto: of tel:',
  blockAt: (kind, place) => `${place}. ${kind}`,
  movedTo: (kind, place, count) => `${kind}, nu ${place} van ${count}`,
  blockRemoved: (kind) => `${kind} is verwijderd`,
  undo: 'Ongedaan maken',
  redo: 'Opnieuw doen',
  undone: 'De laatste wijziging is ongedaan gemaakt',
  redone: 'De wijziging is terug',

  problem: ({ at, problem }, block) =>
    at === 'subject'
      ? 'Schrijf een onderwerp.'
      : at === 'blocks'
        ? 'Voeg minstens één blok toe.'
        : problem === 'link'
          ? `${block}: geef een volledig adres, zoals https://example.com`
          : `${block}: schrijf iets, of verwijder dit blok.`,

  publish: 'Publiceren',
  publishTitle: (number) => `Versie ${number} publiceren`,
  publishText: 'Een versie verandert nooit. Daarna kun je verder met het concept.',
  whatIsNew: 'Wat er nieuw is',
  whatIsNewHint: 'Als je wilt, voor wie later naar de versies kijkt.',
  published: (number) => `Versie ${number} is gepubliceerd`,
  nothingNew: 'Er is niets gewijzigd sinds de laatste versie',

  noVersions: 'Nog geen versies',
  noVersionsText: 'Publiceer het concept om de eerste te maken.',
  open: 'Openen',
  compare: 'Vergelijken',
  compareTitle: 'Versies vergelijken',
  compareWithDraft: 'Vergelijken met het concept',
  one: 'De ene versie',
  other: 'De andere versie',
  putBack: 'Terugzetten als concept',
  putBackTitle: (number) => `Versie ${number} terugzetten?`,
  putBackText: (number) =>
    `Het concept wordt hetzelfde als versie ${number}. Wat je sinds de laatste versie in het concept hebt gewijzigd, ben je kwijt. Alle versies blijven.`,
  putBackDone: (number) => `Het concept is nu hetzelfde als versie ${number}`,

  shown: 'Welke',
  width: 'Breedte',
  computer: 'Computer',
  phone: 'Telefoon',
  previewOf: (what) => `Voorbeeld van ${what.toLowerCase()}`,
  copyHtml: 'HTML kopiëren',
  htmlCopied: 'De HTML is gekopieerd',
  htmlOf: 'De HTML van deze e-mail',

  sendTest: 'Test sturen',
  testText: 'Het onderwerp begint met [Test].',
  sendTo: 'Sturen naar',
  sendIt: 'Sturen',
  testSent: (email) => `De test is naar ${email} gestuurd`,
  cannotTest:
    'Vocator kan nog geen e-mail versturen. Een beheerder stelt dat in onder Instellingen, E-mail.',
}

export const emailWords = { en, nl }
