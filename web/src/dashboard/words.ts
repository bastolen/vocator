import { plural } from '@vocator/ui-kit'

const en = {
  newContacts: (count: number, shown: string) =>
    plural('en', count, {
      one: `${shown} new contact in the last 30 days, besides imports.`,
      other: `${shown} new contacts in the last 30 days, besides imports.`,
    }),
  perDot: (count: number, shown: string) =>
    count === 1 ? 'One dot is one contact.' : `One dot is ${shown} contacts.`,
  graph: 'New contacts for each of the last 30 days',
  graphTitle: 'New contacts',
  today: 'Today',
  import: 'Import',
  contacts: (count: number, shown: string) =>
    plural('en', count, { one: `${shown} contact`, other: `${shown} contacts` }),
  noContacts: 'There are no contacts here yet. New ones will show up here.',
  importContacts: 'Import contacts',

  updatedNow: 'Updated just now',
  updated: (when: string) => `Updated ${when}`,
  updating: 'Updating',
  refresh: (part: string) => `Update ${part}`,
  notUpdated: 'These numbers could not be updated.',
  tryAgain: 'Try again',
  notCounted: 'It took too long or something went wrong. Try it again in a while.',

  attention: 'Needs attention',
  nothingNeeded: 'Nothing needs your attention right now.',
  more: (shown: string) => `And ${shown} more.`,
  segments: 'Segments',
  noSegments: 'There are no segments yet.',
  people: (count: number, shown: string) =>
    plural('en', count, { one: `${shown} person`, other: `${shown} people` }),
  notUpdatedYet: 'Not updated yet',
  inDays: (change: string) => `${change} in 30 days`,
  since: (change: string, day: string) => `${change} since ${day}`,
  allSegments: 'All segments',
  imports: 'Recent imports',
  noImports: 'Nothing is imported yet.',
  allImports: 'All imports',
  entries: 'New form entries',
  noEntries: 'Nobody has sent a form yet.',
  sentBy: (when: string, contact: string) => `${when}, ${contact}`,
  allForms: 'All forms',
  activity: 'Recent activity',
  noActivity: 'Nothing happened yet.',
  allActivity: 'All activity',
  noParts: 'Your role has no parts of the dashboard. An administrator can change that.',
}

const nl: typeof en = {
  newContacts: (count, shown) =>
    plural('nl', count, {
      one: `${shown} nieuw contact in de laatste 30 dagen, naast imports.`,
      other: `${shown} nieuwe contacten in de laatste 30 dagen, naast imports.`,
    }),
  perDot: (count, shown) =>
    count === 1 ? 'Eén stip is één contact.' : `Eén stip is ${shown} contacten.`,
  graph: 'Nieuwe contacten voor elk van de laatste 30 dagen',
  graphTitle: 'Nieuwe contacten',
  today: 'Vandaag',
  import: 'Import',
  contacts: (count, shown) =>
    plural('nl', count, { one: `${shown} contact`, other: `${shown} contacten` }),
  noContacts: 'Er zijn hier nog geen contacten. Nieuwe contacten verschijnen hier.',
  importContacts: 'Contacten importeren',

  updatedNow: 'Zojuist bijgewerkt',
  updated: (when) => `${when} bijgewerkt`,
  updating: 'Wordt bijgewerkt',
  refresh: (part) => `${part} bijwerken`,
  notUpdated: 'Deze aantallen konden niet worden bijgewerkt.',
  tryAgain: 'Opnieuw proberen',
  notCounted: 'Het duurde te lang of er ging iets mis. Probeer het straks nog eens.',

  attention: 'Vraagt aandacht',
  nothingNeeded: 'Er is nu niets dat je aandacht vraagt.',
  more: (shown) => `En nog ${shown}.`,
  segments: 'Segmenten',
  noSegments: 'Er zijn nog geen segmenten.',
  people: (count, shown) =>
    plural('nl', count, { one: `${shown} persoon`, other: `${shown} personen` }),
  notUpdatedYet: 'Nog niet bijgewerkt',
  inDays: (change) => `${change} in 30 dagen`,
  since: (change, day) => `${change} sinds ${day}`,
  allSegments: 'Alle segmenten',
  imports: 'Recente imports',
  noImports: 'Er is nog niets geïmporteerd.',
  allImports: 'Alle imports',
  entries: 'Nieuwe inzendingen',
  noEntries: 'Nog niemand heeft een formulier verstuurd.',
  sentBy: (when, contact) => `${when}, ${contact}`,
  allForms: 'Alle formulieren',
  activity: 'Recente activiteit',
  noActivity: 'Er is nog niets gebeurd.',
  allActivity: 'Alle activiteit',
  noParts: 'Je rol heeft geen onderdelen van het dashboard. Een beheerder kan dat wijzigen.',
}

export const dashboardWords = { en, nl }
