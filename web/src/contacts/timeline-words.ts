import type { ReactNode } from 'react';

import { plural } from '@vocator/ui-kit';

const en = {
  timeline: 'Timeline',
  show: 'Show',
  only: {
    '': 'Everything',
    people: 'Done by people',
    notes: 'Notes',
    changes: 'Changes',
    segments: 'Segments',
    campaigns: 'Campaigns',
    emails: 'Emails',
    forms: 'Forms',
    plugins: 'From plugins',
  },
  nothing: 'Nothing here yet.',
  showOlder: 'Show older',
  noOlder: 'There is nothing older.',
  shown: (count: number, shown: string) =>
    plural('en', count, { one: '1 event', other: `${shown} events` }),
  openAll: 'Open all',
  foldAll: 'Close all',
  allOpen: 'Everything is open',
  allFolded: 'Everything is closed',
  showChanges: 'Show changes',
  hideChanges: 'Hide changes',
  showAnswers: 'Show answers',
  hideAnswers: 'Hide answers',
  /** Above what changed, under the answers. */
  inContact: 'Changed in this contact',

  // What happened. Who did it, or what caused it, has a place of its own.
  added: 'Added to contacts',
  agreed: (website: string) => `Agreed to being followed on ${website}`,
  withdrew: (website: string) => `Does not want to be followed any more on ${website}`,
  changed: 'Details changed',
  oneChanged: (field: string) => `${field} changed`,
  manyChanged: (count: number, shown: string) =>
    plural('en', count, { one: '1 detail changed', other: `${shown} details changed` }),
  changedTags: 'Tags changed',
  newOwner: (owner: string) => `Owner changed to ${owner}`,
  noOwner: 'No longer has an owner',
  joined: (segment: string) => `Joined the segment ${segment}`,
  joinedMany: (shown: string) => `Joined ${shown} segments`,
  left: (segment: string) => `Left the segment ${segment}`,
  leftMany: (shown: string) => `Left ${shown} segments`,
  merged: (other: string) => `Merged with ${other}`,
  different: (other: string) => `Not the same person as ${other}`,
  sameAfterAll: (other: string) => `Maybe the same person as ${other} after all`,
  exported: (count: number, shown: string) =>
    plural('en', count, {
      one: 'Exported in a file with only this contact',
      other: `Exported in a file with ${shown} contacts`,
    }),
  exportedAnswers: (form: string, shown: string, count: number) =>
    plural('en', count, {
      one: `Answers to ${form} exported in a file with only this entry`,
      other: `Answers to ${form} exported in a file with ${shown} entries`,
    }),
  anotherContact: 'another contact',
  contactable: {
    'contact.unsubscribed': 'Unsubscribed',
    'contact.subscribed': 'Subscribed again',
    'contact.blocked': 'Do not contact',
    'contact.unblocked': 'Contact allowed again',
  },
  /** With the link in the email of this name. */
  withEmail: (email: string) => `Link in the email ${email}`,
  /** With the name of the form. */
  sent: (form: string) => `Sent the form ${form}`,
  /** What the merged contact had, and what did not stay. */
  notKept: 'Did not stay',

  // What caused it, when it was not a colleague.
  fitsRules: 'Fits the rules',
  leftRules: 'No longer fits the rules',
  byHand: 'By hand',
  byMerging: 'By merging contacts',
  /** With the name of the file. */
  byImport: 'Import ',
  /** Another system, which used the API. */
  byForm: 'Form',
  byCampaign: 'Campaign',
  byJoining: 'Joined segment',
  /** The link to what someone sent. */
  entry: 'Form entry',
  byApp: (app: string) => `App ${app}`,
  byPlugin: (plugin: string) => `Plugin ${plugin}`,
  byThemselves: 'The contact',
  byVisiting: (website: string) => `Visited ${website}`,
  byProgram: 'A program',
  unknown: 'Not recorded',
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
  broadcast: (segments: string) => (segments ? `Broadcast to ${segments}` : 'Broadcast'),
  bulk: (count: string) => `Changed ${count} contacts at once`,
  reasons: {
    option: 'An option of the field was replaced',
    'owner-deleted': 'The account of the owner was deleted',
    'new-address': 'There is a new email address',
  },
  byService: 'The mail service',
  becauseOfEmail: (email: string) => `By Vocator, after the email ${email}`,
  asSpam: 'Marked as spam',
  noArrival: 'Emails do not arrive at this address.',
  hiddenValue: 'Changed',
  was: (value: ReactNode): ReactNode[] => ['Was ', value],
  wasEmpty: 'Was empty',
  empty: 'Empty',
  owner: 'Owner',
  deletedField: 'A deleted field',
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
};

const nl: typeof en = {
  timeline: 'Tijdlijn',
  show: 'Tonen',
  only: {
    '': 'Alles',
    people: 'Gedaan door mensen',
    notes: 'Notities',
    changes: 'Wijzigingen',
    segments: 'Segmenten',
    campaigns: 'Campagnes',
    emails: 'E-mails',
    forms: 'Formulieren',
    plugins: 'Van plugins',
  },
  nothing: 'Hier staat nog niets.',
  showOlder: 'Ouder tonen',
  noOlder: 'Er is niets ouders.',
  shown: (count, shown) =>
    plural('nl', count, { one: '1 gebeurtenis', other: `${shown} gebeurtenissen` }),
  openAll: 'Alles openen',
  foldAll: 'Alles sluiten',
  allOpen: 'Alles is open',
  allFolded: 'Alles is gesloten',
  showChanges: 'Wijzigingen tonen',
  hideChanges: 'Wijzigingen verbergen',
  showAnswers: 'Antwoorden tonen',
  hideAnswers: 'Antwoorden verbergen',
  inContact: 'Gewijzigd in dit contact',

  added: 'Toegevoegd aan contacten',
  agreed: (website) => `Stemde in met volgen op ${website}`,
  withdrew: (website) => `Wil niet meer gevolgd worden op ${website}`,
  changed: 'Gegevens gewijzigd',
  oneChanged: (field) => `${field} gewijzigd`,
  manyChanged: (count, shown) =>
    plural('nl', count, { one: '1 gegeven gewijzigd', other: `${shown} gegevens gewijzigd` }),
  changedTags: 'Tags gewijzigd',
  newOwner: (owner) => `Eigenaar gewijzigd in ${owner}`,
  noOwner: 'Heeft geen eigenaar meer',
  joined: (segment) => `Zit nu in het segment ${segment}`,
  joinedMany: (shown) => `Zit nu in ${shown} segmenten`,
  left: (segment) => `Zit niet meer in het segment ${segment}`,
  leftMany: (shown) => `Zit niet meer in ${shown} segmenten`,
  merged: (other) => `Samengevoegd met ${other}`,
  different: (other) => `Niet dezelfde persoon als ${other}`,
  sameAfterAll: (other) => `Misschien toch dezelfde persoon als ${other}`,
  exported: (count, shown) =>
    plural('nl', count, {
      one: 'Geëxporteerd in een bestand met alleen dit contact',
      other: `Geëxporteerd in een bestand met ${shown} contacten`,
    }),
  exportedAnswers: (form, shown, count) =>
    plural('nl', count, {
      one: `Antwoorden op ${form} geëxporteerd in een bestand met alleen deze inzending`,
      other: `Antwoorden op ${form} geëxporteerd in een bestand met ${shown} inzendingen`,
    }),
  anotherContact: 'een ander contact',
  contactable: {
    'contact.unsubscribed': 'Uitgeschreven',
    'contact.subscribed': 'Weer ingeschreven',
    'contact.blocked': 'Niet contacteren',
    'contact.unblocked': 'Contact weer toegestaan',
  },
  withEmail: (email) => `Link in de e-mail ${email}`,
  sent: (form) => `Verstuurde het formulier ${form}`,
  notKept: 'Niet gebleven',

  fitsRules: 'Past bij de regels',
  leftRules: 'Past niet meer bij de regels',
  byHand: 'Met de hand',
  byMerging: 'Door contacten samen te voegen',
  byImport: 'Import ',
  byForm: 'Formulier',
  byCampaign: 'Campagne',
  byJoining: 'In segment gekomen',
  entry: 'Inzending',
  byApp: (app) => `App ${app}`,
  byPlugin: (plugin) => `Plugin ${plugin}`,
  byThemselves: 'Het contact',
  byVisiting: (website) => `Bezocht ${website}`,
  byProgram: 'Een programma',
  unknown: 'Niet vastgelegd',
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
  broadcast: (segments) => (segments ? `Broadcast naar ${segments}` : 'Broadcast'),
  bulk: (count) => `Wijzigde ${count} contacten tegelijk`,
  reasons: {
    option: 'Een optie van het veld is vervangen',
    'owner-deleted': 'Het account van de eigenaar is verwijderd',
    'new-address': 'Er is een nieuw e-mailadres',
  },
  byService: 'De maildienst',
  becauseOfEmail: (email) => `Door Vocator, na de e-mail ${email}`,
  asSpam: 'Als spam gemarkeerd',
  noArrival: 'E-mails komen niet aan op dit adres.',
  hiddenValue: 'Gewijzigd',
  was: (value) => ['Was ', value],
  wasEmpty: 'Was leeg',
  empty: 'Leeg',
  owner: 'Eigenaar',
  deletedField: 'Een verwijderd veld',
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
};

export const timelineWords = { en, nl };
