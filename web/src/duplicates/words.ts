import { plural } from '@vocator/ui-kit';

import type { FuzzyKind } from '../../../server/src/match-kinds.ts';

const fuzzy: Record<FuzzyKind, string> = {
  text: 'Capitals, accents, spaces and punctuation do not matter, as in José and jose.',
  phone: 'The way of writing does not matter, as in 06 5550 1234 and +31 6 55501234.',
};

const en = {
  title: 'Duplicate rules',
  intro: 'How Vocator sees that two contacts are the same person.',
  order:
    'The external ID, unique fields and the email address always count first. Then these rules, from top to bottom.',
  newRule: 'New rule',
  addRule: 'Add rule',
  editRule: 'Edit rule',
  edit: 'Edit',
  delete: 'Delete rule',
  deleteTitle: (rule: string) => `Delete the rule ${rule}?`,
  deleted: (rule: string) => `The rule ${rule} is deleted`,
  none: 'No duplicate rules yet',
  noneText:
    'Add a rule for fields that say who someone is, such as the phone number, or the name with the birthdate.',
  shows: 'Shows a possible duplicate',
  updates: 'Updates the existing contact',
  checking: 'Checking contacts',
  broken: 'Does not work',
  brokenText: 'The plugin that compares a field does not run.',
  moved: (rule: string, place: string) => `${rule} is now number ${place}`,
  deleteText:
    'Contacts that are only in the list of possible duplicates because of this rule leave that list. The contacts themselves stay.',

  // The form
  fields: 'Two contacts are the same when these fields match',
  and: 'and',
  field: (place: string) => `Field ${place}`,
  match: (field: string) => `How to compare ${field}`,
  chooseField: 'Choose a field',
  exact: 'Exact',
  exactDetail: 'Every character is the same, also capitals and spaces.',
  fuzzy: 'Fuzzy',
  fuzzyDetail: fuzzy,
  fromPlugin: (title: string, plugin: string) => `Fuzzy, ${title} (${plugin})`,
  emptyIsSame: 'Two empty fields also match',
  addField: 'Add field',
  remove: (field: string) => `Remove ${field}`,
  noField: 'Choose a field.',
  allEmpty: 'At least one field has to be filled in, or all contacts without them would match.',
  action: 'When new details match a contact',
  show: 'Add and show as a possible duplicate',
  showDetail: 'A new contact is added, and someone looks at both.',
  update: 'Update the existing contact',
  updateDetail: 'The new details replace the old ones. No contact is added.',
  onlyShow:
    'A rule with a fuzzy field always adds the contact and shows it as a possible duplicate, because two people can have the same details.',
  byHand:
    'This is for details from plugins. Someone who fills in a contact gets a warning and decides.',

  // What it would find now
  preview: 'With the contacts you have now',
  previewLater: 'Choose the fields to see which contacts match.',
  matches: (count: number, shown: string) =>
    count
      ? plural('en', count, {
          one: '1 contact looks like another one.',
          other: `${shown} contacts look like another one.`,
        })
      : 'No contacts match.',
  leftOut: (count: number, shown: string, most: string) =>
    plural('en', count, {
      one: `1 contact has a value that more than ${most} others have too. It is not shown.`,
      other: `${shown} contacts have a value that more than ${most} others have too. They are not shown.`,
    }),
  tried: (shown: string) => `Only the newest ${shown} contacts were compared here.`,
  examples: 'Examples',

  // The list of possible duplicates
  possible: 'Possible duplicates',
  possibleIntro: 'Contacts that may be the same person.',
  ofOne: 'Only those of one contact.',
  all: 'Show all',
  pairs: (count: number, shown: string) =>
    plural('en', count, { one: '1 pair', other: `${shown} pairs` }),
  noPairs: 'No possible duplicates',
  noPairsText: 'When two contacts look like the same person, they are here.',
  same: (fields: string) => `Same: ${fields}`,
  similar: (fields: string) => `Similar: ${fields}`,
  externalId: 'External ID',
  received: 'A file or another system had the ID of one with the email address of the other',
  different: 'They are different',
  differentFor: (one: string, other: string) => `${one} and ${other} are different`,
  leftList: 'They left the list',
  undo: 'Undo',
  compare: 'Compare',

  // Merging
  merge: 'Merge',
  mergeFor: (one: string, other: string) => `Merge ${one} and ${other}`,
  mergeTitle: 'Merge contacts',
  mergeIntro: 'Choose what stays. The details of who changed last are chosen already.',
  mergeIntroAnonymous: 'Choose what stays. The anonymous contact becomes part of the other one.',
  choose: 'Choose what stays',
  chooseAll: 'Choose all',
  chooseAllOf: (name: string) => `Choose all details of ${name}`,
  staysAnyway: 'Stays anyway',
  timeline: 'Timeline',
  timelineStays: 'Everything that happened with both, with the notes',
  mergeButton: 'Merge contacts',
  mergeQuestion: (one: string, other: string) => `Merge ${one} and ${other}?`,
  mergeText:
    'They become one contact. This cannot be undone. Links to both keep working, and the timeline shows which details did not stay.',
  merged: 'The contacts are merged',
  mayNotMerge: 'To merge these contacts, your role has to let you edit and delete both.',
  mergeGone: 'These contacts cannot be merged',
  mergeGoneText:
    'One of them is gone, they are merged already, or your role does not let you see both.',
  lookAgain: 'Look again',
};

const nl: typeof en = {
  title: 'Regels voor dubbele contacten',
  intro: 'Hoe Vocator ziet dat twee contacten dezelfde persoon zijn.',
  order:
    'Het externe ID, unieke velden en het e-mailadres tellen altijd eerst. Daarna deze regels, van boven naar beneden.',
  newRule: 'Nieuwe regel',
  addRule: 'Regel toevoegen',
  editRule: 'Regel bewerken',
  edit: 'Bewerken',
  delete: 'Regel verwijderen',
  deleteTitle: (rule) => `De regel ${rule} verwijderen?`,
  deleted: (rule) => `De regel ${rule} is verwijderd`,
  none: 'Nog geen regels voor dubbele contacten',
  noneText:
    'Voeg een regel toe voor velden die zeggen wie iemand is, zoals het telefoonnummer, of de naam met de geboortedatum.',
  shows: 'Toont een mogelijk dubbel contact',
  updates: 'Werkt het bestaande contact bij',
  checking: 'Contacten worden vergeleken',
  broken: 'Werkt niet',
  brokenText: 'De plugin die een veld vergelijkt, draait niet.',
  moved: (rule, place) => `${rule} is nu nummer ${place}`,
  deleteText:
    'Contacten die alleen door deze regel in de lijst met mogelijk dubbele contacten staan, gaan uit die lijst. De contacten zelf blijven.',

  fields: 'Twee contacten zijn dezelfde als deze velden overeenkomen',
  and: 'en',
  field: (place) => `Veld ${place}`,
  match: (field) => `Hoe je ${field} vergelijkt`,
  chooseField: 'Kies een veld',
  exact: 'Exact',
  exactDetail: 'Elk teken is hetzelfde, ook hoofdletters en spaties.',
  fuzzy: 'Fuzzy',
  fuzzyDetail: {
    text: 'Hoofdletters, accenten, spaties en leestekens maken niet uit, zoals bij José en jose.',
    phone: 'De schrijfwijze maakt niet uit, zoals bij 06 5550 1234 en +31 6 55501234.',
  },
  fromPlugin: (title, plugin) => `Fuzzy, ${title} (${plugin})`,
  emptyIsSame: 'Twee lege velden komen ook overeen',
  addField: 'Veld toevoegen',
  remove: (field) => `${field} verwijderen`,
  noField: 'Kies een veld.',
  allEmpty:
    'Minstens één veld moet ingevuld zijn, anders komen alle contacten zonder die velden overeen.',
  action: 'Als nieuwe gegevens bij een contact passen',
  show: 'Toevoegen en tonen als mogelijk dubbel',
  showDetail: 'Er komt een nieuw contact bij, en iemand bekijkt ze allebei.',
  update: 'Het bestaande contact bijwerken',
  updateDetail: 'De nieuwe gegevens vervangen de oude. Er komt geen contact bij.',
  onlyShow:
    'Een regel met een fuzzy veld voegt het contact altijd toe en toont het als mogelijk dubbel, want twee mensen kunnen dezelfde gegevens hebben.',
  byHand:
    'Dit geldt voor gegevens van plugins. Wie zelf een contact invult, krijgt een waarschuwing en beslist.',

  preview: 'Bij de contacten die je nu hebt',
  previewLater: 'Kies de velden om te zien welke contacten overeenkomen.',
  matches: (count, shown) =>
    count
      ? plural('nl', count, {
          one: '1 contact lijkt op een ander.',
          other: `${shown} contacten lijken op een ander.`,
        })
      : 'Er komen geen contacten overeen.',
  leftOut: (count, shown, most) =>
    plural('nl', count, {
      one: `1 contact heeft een waarde die meer dan ${most} andere ook hebben. Dat wordt niet getoond.`,
      other: `${shown} contacten hebben een waarde die meer dan ${most} andere ook hebben. Die worden niet getoond.`,
    }),
  tried: (shown) => `Hier zijn alleen de nieuwste ${shown} contacten vergeleken.`,
  examples: 'Voorbeelden',

  possible: 'Mogelijk dubbele contacten',
  possibleIntro: 'Contacten die misschien dezelfde persoon zijn.',
  ofOne: 'Alleen die van één contact.',
  all: 'Alles tonen',
  pairs: (count, shown) => plural('nl', count, { one: '1 paar', other: `${shown} paren` }),
  noPairs: 'Geen mogelijk dubbele contacten',
  noPairsText: 'Als twee contacten dezelfde persoon lijken, staan ze hier.',
  same: (fields) => `Hetzelfde: ${fields}`,
  similar: (fields) => `Lijkt op elkaar: ${fields}`,
  externalId: 'Extern ID',
  received: 'Een bestand of ander systeem had het ID van de een met het e-mailadres van de ander',
  different: 'Dit zijn verschillende mensen',
  differentFor: (one, other) => `${one} en ${other} zijn verschillende mensen`,
  leftList: 'Ze staan niet meer in de lijst',
  undo: 'Ongedaan maken',
  compare: 'Vergelijken',

  merge: 'Samenvoegen',
  mergeFor: (one, other) => `${one} en ${other} samenvoegen`,
  mergeTitle: 'Contacten samenvoegen',
  mergeIntro: 'Kies wat blijft. De gegevens van wie het laatst is gewijzigd, zijn al gekozen.',
  mergeIntroAnonymous: 'Kies wat blijft. Het anonieme contact wordt een deel van het andere.',
  choose: 'Kies wat blijft',
  chooseAll: 'Alles kiezen',
  chooseAllOf: (name) => `Alle gegevens van ${name} kiezen`,
  staysAnyway: 'Blijft altijd',
  timeline: 'Tijdlijn',
  timelineStays: 'Alles wat er met beide is gebeurd, met de notities',
  mergeButton: 'Contacten samenvoegen',
  mergeQuestion: (one, other) => `${one} en ${other} samenvoegen?`,
  mergeText:
    'Ze worden één contact. Je kunt dit niet ongedaan maken. Links naar beide blijven werken, en de tijdlijn toont welke gegevens niet zijn gebleven.',
  merged: 'De contacten zijn samengevoegd',
  mayNotMerge:
    'Om deze contacten samen te voegen, moet je ze met je rol allebei mogen bewerken en verwijderen.',
  mergeGone: 'Deze contacten kunnen niet worden samengevoegd',
  mergeGoneText:
    'Een van de twee is weg, ze zijn al samengevoegd, of je mag ze met je rol niet allebei zien.',
  lookAgain: 'Opnieuw bekijken',
};

export const duplicateWords = { en, nl };
