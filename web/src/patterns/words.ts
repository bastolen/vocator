const en = {
  patterns: 'Patterns',
  search: 'Search patterns',
  insert: 'Insert a pattern',
  notFound: 'No pattern has this name',
  found: (count: number, shown: string): string => (count === 1 ? '1 result' : `${shown} results`),
  noneToInsert:
    'There are no patterns to insert yet. Select one or more blocks in the email and choose Create pattern.',
  category: 'Category',
  noCategory: 'Uncategorized',
  newCategory: 'New category',
  categoryHint: 'Optional, such as Headers or Footers. It keeps a long list tidy.',
  synced: 'Synced',
  normal: 'Normal',
  empty: 'There is nothing in this pattern yet.',
  inserted: (name: string) => `${name} is inserted`,
  from: (name: string) => `From ${name}`,

  // Choosing several blocks, and making a pattern of them
  several: (count: string) => `${count} blocks selected`,
  severalText: 'You can delete them together, or create a pattern of them.',
  isSelected: (block: string) => `${block}, selected`,
  selectNext: 'Also select the next block',
  create: 'Create pattern',
  newPattern: 'New pattern',
  createText: (count: number): string =>
    count === 1
      ? 'You can then insert this block in every email.'
      : 'You can then insert these blocks in every email.',
  name: 'Name',
  syncedHint:
    'The pattern stays the same in every email that has it. When you publish a change, it reaches all of them.',
  cannotEdit: 'You need permission to edit emails for this.',
  cannotInBlock: 'This only works for blocks that are not in a group or in columns.',
  cannotInSynced: 'A synced pattern cannot have another synced pattern in it.',
  cannotTwice: 'This does not work, because there is a synced pattern in what you selected.',
  made: (name: string) => `The pattern ${name} is ready to use`,

  // A synced pattern in an email
  blockName: (block: string, name: string) => `${block}: ${name}`,
  blockText:
    'This is the same in every email that has it. To change it only here, detach it first.',
  loading: 'Loading the pattern',
  gone: 'This pattern was deleted.',
  edit: 'Edit pattern',
  detach: 'Detach',
  detached: (name: string) => `${name} is normal blocks now`,

  // The page with all patterns
  intro: 'Parts of an email that you use more than once, such as a header or a footer.',
  none: 'No patterns yet',
  noneText: 'Make one here, or select one or more blocks in an email and choose Create pattern.',
  kind: 'Kind',
  usedIn: 'Used in',
  whereUsed: 'Where it is used',
  emails: (count: number, shown: string): string => (count === 1 ? '1 email' : `${shown} emails`),
  copies: 'Not tracked',
  lastChanged: 'Last changed',
  rename: 'Name and category',
  renamed: (name: string) => `The pattern is called ${name} now`,
  save: 'Save',
  deletePattern: 'Delete pattern',
  deleteNormal: 'Emails that have its blocks keep them. This cannot be undone.',
  deleteUnused: 'Nothing uses this pattern. This cannot be undone.',
  deleteUsed: 'These keep the content as normal blocks. This cannot be undone.',
  inTemplate: (name: string) => `the template ${name}`,
  inPattern: (name: string) => `the pattern ${name}`,
  usedText: 'These emails have this pattern:',
  usedNowhere: 'No email has this pattern yet.',
  normalText:
    'Emails get their own copy of a normal pattern. Vocator does not keep track of those, and a change here does not reach them.',

  // One pattern
  pattern: 'Pattern',
  look: 'A pattern has the look of the email that it is in. Here you see the look of a new email.',
  previewOf: (name: string) => `Preview of ${name}`,
  live: 'Live',
  draft: 'Draft',
  newerDraft: 'Live, with a newer draft',
  version: 'Version',
  draftText: 'Nobody can insert this pattern in an email until you publish it.',
  newerText: 'Emails still have the live version. They only change when you publish the draft.',
  liveText: 'This is what emails have. What you change stays a draft until you publish it.',
  liveOnly: 'This is what emails have now.',
  copyNewer: 'Whoever inserts this pattern gets the live version, until you publish the draft.',
  copyLive:
    'Whoever inserts this pattern gets this. What you change stays a draft until you publish it.',
  copyOnly: 'This is what someone gets who inserts this pattern now.',
  copyPublish:
    'Whoever inserts this pattern after this gets the new version. Emails that already have it keep their own copy, so they do not change.',
  saved: 'Saved',
  saving: 'Saving',
  draftSaved: 'The draft is saved',
  notSaved: 'Your last changes are not saved.',
  otherChange: 'This pattern was changed somewhere else.',
  discard: 'Discard draft',
  discardTitle: 'Discard the draft?',
  discardText:
    'The pattern is then the same as the live version again. You lose what you changed since you published it.',
  discarded: 'The pattern is the same as the live version again',
  publish: 'Publish',
  publishTitle: (name: string) => `Publish ${name}?`,
  publishText: (count: number, shown: string): string =>
    count === 0
      ? 'No published email has this pattern yet.'
      : count === 1
        ? 'One published email changes too. Whoever gets it from now on, gets the new pattern:'
        : `${shown} published emails change too. Whoever gets them from now on, gets the new pattern:`,
  published: (count: number, shown: string): string =>
    count === 0
      ? 'The pattern is published'
      : count === 1
        ? 'The pattern is published, also in 1 email'
        : `The pattern is published, also in ${shown} emails`,
  nothingNew: 'Nothing has changed since you published it',
  cannotPublish: 'To publish a synced pattern, you also need permission to edit emails.',
}

export type PatternWords = typeof en

const nl: PatternWords = {
  patterns: 'Patronen',
  search: 'Patronen zoeken',
  insert: 'Een patroon invoegen',
  notFound: 'Geen patroon heeft deze naam',
  found: (count, shown) => (count === 1 ? '1 resultaat' : `${shown} resultaten`),
  noneToInsert:
    'Er zijn nog geen patronen om in te voegen. Selecteer een of meer blokken in de e-mail en kies Patroon maken.',
  category: 'Categorie',
  noCategory: 'Zonder categorie',
  newCategory: 'Nieuwe categorie',
  categoryHint:
    'Niet verplicht, zoals Headers of Footers. Zo blijft een lange lijst overzichtelijk.',
  synced: 'Gesynchroniseerd',
  normal: 'Normaal',
  empty: 'Er staat nog niets in dit patroon.',
  inserted: (name) => `${name} is ingevoegd`,
  from: (name: string) => `Van ${name}`,

  several: (count) => `${count} blokken geselecteerd`,
  severalText: 'Je kunt ze samen verwijderen, of er een patroon van maken.',
  isSelected: (block) => `${block}, geselecteerd`,
  selectNext: 'Ook het volgende blok selecteren',
  create: 'Patroon maken',
  newPattern: 'Nieuw patroon',
  createText: (count) =>
    count === 1
      ? 'Je kunt dit blok daarna in elke e-mail invoegen.'
      : 'Je kunt deze blokken daarna in elke e-mail invoegen.',
  name: 'Naam',
  syncedHint:
    'Het patroon blijft hetzelfde in elke e-mail die het heeft. Publiceer je een wijziging, dan komt die in al die e-mails.',
  cannotEdit: 'Hiervoor moet je e-mails mogen bewerken.',
  cannotInBlock: 'Dit kan alleen met blokken die niet in een groep of in kolommen staan.',
  cannotInSynced: 'In een gesynchroniseerd patroon kan geen ander gesynchroniseerd patroon.',
  cannotTwice: 'Dit kan niet, omdat er een gesynchroniseerd patroon in je selectie zit.',
  made: (name) => `Het patroon ${name} is klaar voor gebruik`,

  blockName: (block, name) => `${block}: ${name}`,
  blockText:
    'Dit is hetzelfde in elke e-mail die het heeft. Wil je het alleen hier wijzigen, koppel het dan eerst los.',
  loading: 'Het patroon wordt geladen',
  gone: 'Dit patroon is verwijderd.',
  edit: 'Patroon bewerken',
  detach: 'Loskoppelen',
  detached: (name) => `${name} bestaat nu uit gewone blokken`,

  intro: 'Delen van een e-mail die je vaker gebruikt, zoals een kop of een voettekst.',
  none: 'Nog geen patronen',
  noneText:
    'Maak er hier een, of selecteer een of meer blokken in een e-mail en kies Patroon maken.',
  kind: 'Soort',
  usedIn: 'Gebruikt in',
  whereUsed: 'Waar het gebruikt wordt',
  emails: (count, shown) => (count === 1 ? '1 e-mail' : `${shown} e-mails`),
  copies: 'Niet bijgehouden',
  lastChanged: 'Laatst gewijzigd',
  rename: 'Naam en categorie',
  renamed: (name) => `Het patroon heet nu ${name}`,
  save: 'Opslaan',
  deletePattern: 'Patroon verwijderen',
  deleteNormal: 'E-mails met de blokken ervan houden die. Je kunt dit niet ongedaan maken.',
  deleteUnused: 'Niets gebruikt dit patroon. Je kunt dit niet ongedaan maken.',
  deleteUsed: 'Deze houden de inhoud als gewone blokken. Je kunt dit niet ongedaan maken.',
  inTemplate: (name) => `het sjabloon ${name}`,
  inPattern: (name) => `het patroon ${name}`,
  usedText: 'Deze e-mails hebben dit patroon:',
  usedNowhere: 'Nog geen e-mail heeft dit patroon.',
  normalText:
    'E-mails krijgen een eigen kopie van een normaal patroon. Vocator houdt die niet bij, en een wijziging hier komt daar niet in.',

  pattern: 'Patroon',
  look: 'Een patroon krijgt de stijl van de e-mail waar het in zit. Hier zie je de stijl van een nieuwe e-mail.',
  previewOf: (name) => `Voorbeeld van ${name}`,
  live: 'Live',
  draft: 'Concept',
  newerDraft: 'Live, met een nieuwer concept',
  version: 'Versie',
  draftText: 'Niemand kan dit patroon in een e-mail invoegen tot je het publiceert.',
  newerText: 'E-mails hebben nog de live versie. Ze wijzigen pas als je het concept publiceert.',
  liveText: 'Dit staat in de e-mails. Wat je wijzigt, blijft een concept tot je het publiceert.',
  liveOnly: 'Dit staat nu in de e-mails.',
  copyNewer: 'Wie dit patroon invoegt, krijgt de live versie, tot je het concept publiceert.',
  copyLive:
    'Wie dit patroon invoegt, krijgt dit. Wat je wijzigt, blijft een concept tot je het publiceert.',
  copyOnly: 'Dit krijgt iemand die dit patroon nu invoegt.',
  copyPublish:
    'Wie dit patroon hierna invoegt, krijgt de nieuwe versie. E-mails die het al hebben, houden hun eigen kopie en wijzigen dus niet.',
  saved: 'Opgeslagen',
  saving: 'Wordt opgeslagen',
  draftSaved: 'Het concept is opgeslagen',
  notSaved: 'Je laatste wijzigingen zijn niet opgeslagen.',
  otherChange: 'Dit patroon is ergens anders gewijzigd.',
  discard: 'Concept weggooien',
  discardTitle: 'Het concept weggooien?',
  discardText:
    'Het patroon is dan weer hetzelfde als de live versie. Wat je hebt gewijzigd sinds je het publiceerde, ben je kwijt.',
  discarded: 'Het patroon is weer hetzelfde als de live versie',
  publish: 'Publiceren',
  publishTitle: (name) => `${name} publiceren?`,
  publishText: (count, shown) =>
    count === 0
      ? 'Nog geen gepubliceerde e-mail heeft dit patroon.'
      : count === 1
        ? 'Eén gepubliceerde e-mail wijzigt mee. Wie die vanaf nu krijgt, krijgt het nieuwe patroon:'
        : `${shown} gepubliceerde e-mails wijzigen mee. Wie die vanaf nu krijgt, krijgt het nieuwe patroon:`,
  published: (count, shown) =>
    count === 0
      ? 'Het patroon is gepubliceerd'
      : count === 1
        ? 'Het patroon is gepubliceerd, ook in 1 e-mail'
        : `Het patroon is gepubliceerd, ook in ${shown} e-mails`,
  nothingNew: 'Er is niets gewijzigd sinds je het publiceerde',
  cannotPublish:
    'Om een gesynchroniseerd patroon te publiceren, moet je ook e-mails mogen bewerken.',
}

export const patternWords = { en, nl }
