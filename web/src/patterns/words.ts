const en = {
  patterns: 'Patterns',
  search: 'Search patterns',
  insert: 'Insert a pattern',
  notFound: 'No pattern has this name',
  synced: 'Synced',
  normal: 'Normal',
  empty: 'There is nothing in this pattern yet.',
  inserted: (name: string) => `${name} is inserted`,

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

  blockName: (block, name) => `${block}: ${name}`,
  blockText:
    'Dit is hetzelfde in elke e-mail die het heeft. Wil je het alleen hier wijzigen, koppel het dan eerst los.',
  loading: 'Het patroon wordt geladen',
  gone: 'Dit patroon is verwijderd.',
  detach: 'Loskoppelen',
  detached: (name) => `${name} bestaat nu uit gewone blokken`,
}

export const patternWords = { en, nl }
