import { plural } from '@vocator/ui-kit'
import type { ReactNode } from 'react'

const en = {
  timeline: 'Timeline',
  show: 'Show',
  only: {
    '': 'Everything',
    notes: 'Notes',
    changes: 'Changes',
    segments: 'Segments',
    plugins: 'From plugins',
  },
  nothing: 'Nothing here yet.',
  showOlder: 'Show older',
  noOlder: 'There is nothing older.',
  shown: (count: number, shown: string) =>
    plural('en', count, { one: '1 event', other: `${shown} events` }),
  showAll: 'Show all',
  showLess: 'Show less',

  // `who` is empty when it was not a colleague.
  added: (who: string) => (who ? `${who} added this contact` : 'Added to contacts'),
  changedDetails: (who: string) => (who ? `${who} changed the details` : 'Details changed'),
  changedTags: (who: string) => (who ? `${who} changed the tags` : 'Tags changed'),
  changedOwner: (who: string) => (who ? `${who} changed the owner` : 'Owner changed'),
  joined: (segment: string) => `Joined the segment ${segment}`,
  left: (segment: string) => `Left the segment ${segment}`,
  /** What made them join or leave. */
  causes: {
    rules: { joined: () => 'Fits the rules', left: () => 'No longer fits the rules' },
    user: {
      joined: (who: string) => (who ? `Added by ${who}` : 'Added by hand'),
      left: (who: string) => (who ? `Removed by ${who}` : 'Removed by hand'),
    },
    merge: { joined: (who: string) => `Merged by ${who}`, left: (who: string) => `Merged by ${who}` },
  },
  wroteNote: (who: string) => (who ? `${who} wrote a note` : 'Note'),
  /** Around two values that can be more than text. */
  change: (field: string, from: ReactNode, to: ReactNode): ReactNode[] => [
    `${field}: from `,
    from,
    ' to ',
    to,
  ],
  merged: (who: string, other: string) =>
    who ? `${who} merged ${other} into this contact` : `${other} was merged into this contact`,
  different: (who: string, other: string) =>
    who ? `${who} said that this is not ${other}` : `Not the same person as ${other}`,
  sameAfterAll: (who: string, other: string) =>
    who
      ? `${who} said that this may be ${other} after all`
      : `Maybe the same person as ${other} after all`,
  exported: (who: string) => (who ? `${who} exported this contact` : 'Exported'),
  inFile: (count: number, shown: string) =>
    plural('en', count, {
      one: 'In a file with only this contact',
      other: `In a file with ${shown} contacts`,
    }),
  anotherContact: 'another contact',
  /** What the merged contact had, and what did not stay. */
  notKept: (field: string, value: ReactNode): ReactNode[] => [`Did not stay: ${field} `, value],
  notKeptHidden: (field: string) => `Did not stay: ${field}`,
  /** With the name of the file. */
  addedByImport: 'Added with import ',
  changedByImport: 'Updated with import ',
  /** Why details from elsewhere changed this contact, or why it is a possible duplicate. */
  matched: {
    id: 'Matched by the Vocator ID',
    externalId: 'Matched by the external ID',
    oldExternalId: 'Matched by the external ID of a contact that was merged into this one',
    email: 'Matched by the email address',
    unique: (fields: string) => `Matched by the unique field ${fields}`,
    rule: (fields: string) => `Matched by the duplicate rule ${fields}`,
  },
  looksLike: {
    email: 'Several contacts have this email address, so this one was added',
    unique: (fields: string) =>
      `Several contacts match by the unique field ${fields}, so this one was added`,
    rule: (fields: string) => `Possible duplicate by the rule ${fields}`,
  },
  /** What caused a change that nobody made on the page of this contact. */
  bulk: (count: string) => `In a change of ${count} contacts at once`,
  reasons: {
    option: 'Because an option of the field was replaced',
    'owner-deleted': 'Because the account of the owner was deleted',
  },
  onlyChanged: (field: string) => `${field}: changed`,
  empty: 'nothing',
  deletedField: 'A deleted field',
  addedTags: (tags: string) => `Added: ${tags}`,
  removedTags: (tags: string) => `Removed: ${tags}`,
  edited: (when: string) => `Edited on ${when}`,
  pluginGone: 'Something from a plugin that is not here now',

  writeNote: 'Write a note',
  editNote: 'Edit note',
  note: 'Note',
  noteHint: 'Everyone who can see this contact can read it.',
  noteEmpty: 'Write something first.',
  /** Which note a menu is for. */
  noteOf: (when: string) => `the note of ${when}`,
  deleteNote: 'Delete note',
  deleteQuestion: 'Delete this note?',
  deleteText: 'It is deleted for good, also for your colleagues. This cannot be undone.',
  noteDeleted: 'The note is deleted',
}

const nl: typeof en = {
  timeline: 'Tijdlijn',
  show: 'Tonen',
  only: {
    '': 'Alles',
    notes: 'Notities',
    changes: 'Wijzigingen',
    segments: 'Segmenten',
    plugins: 'Van plugins',
  },
  nothing: 'Hier staat nog niets.',
  showOlder: 'Ouder tonen',
  noOlder: 'Er is niets ouders.',
  shown: (count, shown) =>
    plural('nl', count, { one: '1 gebeurtenis', other: `${shown} gebeurtenissen` }),
  showAll: 'Alles tonen',
  showLess: 'Minder tonen',

  added: (who) => (who ? `${who} heeft dit contact toegevoegd` : 'Toegevoegd aan contacten'),
  changedDetails: (who) => (who ? `${who} heeft de gegevens gewijzigd` : 'Gegevens gewijzigd'),
  changedTags: (who) => (who ? `${who} heeft de tags gewijzigd` : 'Tags gewijzigd'),
  changedOwner: (who) => (who ? `${who} heeft de eigenaar gewijzigd` : 'Eigenaar gewijzigd'),
  joined: (segment) => `Zit nu in het segment ${segment}`,
  left: (segment) => `Zit niet meer in het segment ${segment}`,
  causes: {
    rules: { joined: () => 'Past bij de regels', left: () => 'Past niet meer bij de regels' },
    user: {
      joined: (who) => (who ? `Toegevoegd door ${who}` : 'Met de hand toegevoegd'),
      left: (who) => (who ? `Verwijderd door ${who}` : 'Met de hand verwijderd'),
    },
    merge: { joined: (who) => `Samengevoegd door ${who}`, left: (who) => `Samengevoegd door ${who}` },
  },
  wroteNote: (who) => (who ? `${who} heeft een notitie geschreven` : 'Notitie'),
  change: (field, from, to) => [`${field}: van `, from, ' naar ', to],
  merged: (who, other) =>
    who ? `${who} heeft ${other} hiermee samengevoegd` : `${other} is hiermee samengevoegd`,
  different: (who, other) =>
    who ? `${who} heeft aangegeven dat dit niet ${other} is` : `Niet dezelfde persoon als ${other}`,
  sameAfterAll: (who, other) =>
    who
      ? `${who} heeft aangegeven dat dit toch ${other} kan zijn`
      : `Misschien toch dezelfde persoon als ${other}`,
  exported: (who) => (who ? `${who} heeft dit contact geëxporteerd` : 'Geëxporteerd'),
  inFile: (count, shown) =>
    plural('nl', count, {
      one: 'In een bestand met alleen dit contact',
      other: `In een bestand met ${shown} contacten`,
    }),
  anotherContact: 'een ander contact',
  notKept: (field, value) => [`Niet gebleven: ${field} `, value],
  notKeptHidden: (field) => `Niet gebleven: ${field}`,
  addedByImport: 'Toegevoegd met import ',
  changedByImport: 'Bijgewerkt met import ',
  matched: {
    id: 'Herkend aan het Vocator-ID',
    externalId: 'Herkend aan het externe ID',
    oldExternalId: 'Herkend aan het externe ID van een contact dat hiermee is samengevoegd',
    email: 'Herkend aan het e-mailadres',
    unique: (fields) => `Herkend aan het unieke veld ${fields}`,
    rule: (fields) => `Herkend door de regel ${fields}`,
  },
  looksLike: {
    email: 'Meerdere contacten hebben dit e-mailadres, daarom is dit contact toegevoegd',
    unique: (fields) =>
      `Meerdere contacten passen bij het unieke veld ${fields}, daarom is dit contact toegevoegd`,
    rule: (fields) => `Mogelijk dubbel door de regel ${fields}`,
  },
  bulk: (count) => `In een wijziging van ${count} contacten tegelijk`,
  reasons: {
    option: 'Omdat een optie van het veld is vervangen',
    'owner-deleted': 'Omdat het account van de eigenaar is verwijderd',
  },
  onlyChanged: (field) => `${field}: gewijzigd`,
  empty: 'niets',
  deletedField: 'Een verwijderd veld',
  addedTags: (tags) => `Toegevoegd: ${tags}`,
  removedTags: (tags) => `Verwijderd: ${tags}`,
  edited: (when) => `Bewerkt op ${when}`,
  pluginGone: 'Iets van een plugin die er nu niet is',

  writeNote: 'Notitie schrijven',
  editNote: 'Notitie bewerken',
  note: 'Notitie',
  noteHint: 'Iedereen die dit contact kan zien, kan de notitie lezen.',
  noteEmpty: 'Schrijf eerst iets.',
  noteOf: (when) => `de notitie van ${when}`,
  deleteNote: 'Notitie verwijderen',
  deleteQuestion: 'Deze notitie verwijderen?',
  deleteText:
    'De notitie wordt definitief verwijderd, ook voor je collega’s. Je kunt dit niet ongedaan maken.',
  noteDeleted: 'De notitie is verwijderd',
}

export const timelineWords = { en, nl }
