const en = {
  patterns: 'Patterns',
  search: 'Search patterns',
  insert: 'Insert a pattern',
  notFound: 'No pattern has this name',
  synced: 'Synced',
  normal: 'Normal',
  empty: 'There is nothing in this pattern yet.',
  inserted: (name: string) => `${name} is inserted`,

  // Choosing several blocks, and making a pattern of them
  several: (count: string) => `${count} blocks selected`,
  isSelected: (block: string) => `${block}, selected`,
  selectNext: 'Also select the next block',
  create: 'Create pattern',
  createText: (count: number): string =>
    count === 1
      ? 'You can then insert this block in every email.'
      : 'You can then insert these blocks in every email.',
  name: 'Name',
  syncedHint:
    'The pattern stays the same in every email that has it. When you publish a change, it reaches all of them.',
  cannotEdit: 'You need permission to edit emails for this.',
  cannotInBlock: 'This only works for blocks that are not in a group or in columns.',
  cannotTwice: 'This does not work, because there is a synced pattern in what you selected.',
  made: (name: string) => `The pattern ${name} is ready to use`,

  // A synced pattern in an email
  blockName: (block: string, name: string) => `${block}: ${name}`,
  blockText:
    'This is the same in every email that has it. To change it only here, detach it first.',
  loading: 'Loading the pattern',
  gone: 'This pattern was deleted.',
  detach: 'Detach',
  detached: (name: string) => `${name} is normal blocks now`,
}

type PatternWords = typeof en

const nl: PatternWords = {
  patterns: 'Patronen',
  search: 'Patronen zoeken',
  insert: 'Een patroon invoegen',
  notFound: 'Geen patroon heeft deze naam',
  synced: 'Gesynchroniseerd',
  normal: 'Normaal',
  empty: 'Er staat nog niets in dit patroon.',
  inserted: (name) => `${name} is ingevoegd`,

  several: (count) => `${count} blokken geselecteerd`,
  isSelected: (block) => `${block}, geselecteerd`,
  selectNext: 'Ook het volgende blok selecteren',
  create: 'Patroon maken',
  createText: (count) =>
    count === 1
      ? 'Je kunt dit blok daarna in elke e-mail invoegen.'
      : 'Je kunt deze blokken daarna in elke e-mail invoegen.',
  name: 'Naam',
  syncedHint:
    'Het patroon blijft hetzelfde in elke e-mail die het heeft. Publiceer je een wijziging, dan komt die in al die e-mails.',
  cannotEdit: 'Hiervoor moet je e-mails mogen bewerken.',
  cannotInBlock: 'Dit kan alleen met blokken die niet in een groep of in kolommen staan.',
  cannotTwice: 'Dit kan niet, omdat er een gesynchroniseerd patroon in je selectie zit.',
  made: (name) => `Het patroon ${name} is klaar voor gebruik`,

  blockName: (block, name) => `${block}: ${name}`,
  blockText:
    'Dit is hetzelfde in elke e-mail die het heeft. Wil je het alleen hier wijzigen, koppel het dan eerst los.',
  loading: 'Het patroon wordt geladen',
  gone: 'Dit patroon is verwijderd.',
  detach: 'Loskoppelen',
  detached: (name) => `${name} bestaat nu uit gewone blokken`,
}

export const patternWords = { en, nl }
