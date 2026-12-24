import { plural } from '@vocator/ui-kit'
import type { ReactNode } from 'react'

const en = {
  timeline: 'Timeline',
  show: 'Show',
  only: {
    '': 'Everything',
    notes: 'Notes',
    changes: 'Changes',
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
  wroteNote: (who: string) => (who ? `${who} wrote a note` : 'Note'),
  /** Around two values that can be more than text. */
  change: (field: string, from: ReactNode, to: ReactNode): ReactNode[] =>
    [`${field}: from `, from, ' to ', to],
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
  wroteNote: (who) => (who ? `${who} heeft een notitie geschreven` : 'Notitie'),
  change: (field, from, to) => [`${field}: van `, from, ' naar ', to],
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
