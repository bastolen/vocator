import { plural } from '@vocator/ui-kit';

type Kind = 'button' | 'picture' | 'text' | 'plain';

const en = {
  fix: 'Fix link',
  fixThis: (link: string) => `Fix link ${link}`,
  intro:
    'It works right away for everyone who clicks it, also in emails that arrived earlier. New emails get the new address too.',
  now: 'Address now',
  people: (count: number, shown: string) =>
    count
      ? plural('en', count, {
          one: '1 person clicked this address.',
          other: `${shown} people clicked this address.`,
        })
      : 'Nobody clicked this address yet.',
  address: 'New address',
  wasBefore: 'This is the old address. Save it to undo the fix.',
  inDraft: 'Do you want this changed in the draft email as well?',
  draftYes: 'Yes',
  draftYesText: 'The other changes in the draft stay unpublished.',
  draftNo: 'No',
  draftNoText: 'The draft keeps the old address.',
  noChoice: 'Choose yes or no.',
  /** What the new version says about itself. */
  note: 'Link fixed',
  notSaved: 'Vocator could not save your draft. Go to the draft and try again.',
  onlyNew: 'Only new emails get the new address',
  onlyNewText:
    'The emails that you sent had Follow clicks off, so their links keep the old address.',
  empty: 'Fill in the new address.',
  same: 'The link goes to this address already.',
  places: 'Where to fix it',
  placesHint: 'This address is in the email more than once. Untick the places that are right.',
  noPlaces: 'Tick at least one place.',
  place: (kind: Kind, label: string) =>
    ({
      button: label ? `Button “${label}”` : 'Button without text',
      picture: label ? `Picture “${label}”` : 'Picture without alt text',
      text: label ? `Text “${label}”` : 'Link without text',
      plain: 'Only in the plain text of the email',
    })[kind],
  nth: (place: string, nth: string) => `${place} (${nth})`,
  inPattern: (names: string) => `In the synced pattern ${names}`,
  notInPattern: (names: string) =>
    `In the synced pattern ${names}. To fix it there, you need permission to edit patterns.`,
  allInPattern: 'You cannot fix this link',
  allInPatternText: (names: string) =>
    `It is in the synced pattern ${names}. To fix it, you need permission to edit patterns.`,
  next: 'Next',
  fixPattern: (name: string) => `Change the pattern ${name} too?`,
  fixPatterns: 'Change these patterns too?',
  patternText: 'This link is in a synced pattern. When you fix it, the pattern changes everywhere.',
  patternName: (name: string) => `Pattern ${name}`,
  changeToo: 'These change with it:',
  emails: 'Emails',
  pages: 'Landing pages',
  changeNothing: 'No other email or landing page changes with it.',
  inPatternDraft: (name: string) =>
    `Do you want this changed in the draft of the pattern ${name} as well?`,
  notPages:
    'This pattern is on a published landing page. To change it, you need permission to edit landing pages.',
  fixEverywhere: 'Fix everywhere',
  notFollowed: 'This link cannot be fixed',
  notFollowedText:
    'These emails were sent with Follow clicks off, so the link goes straight to the website.',
  someNotFollowed: (count: number, shown: string) =>
    plural('en', count, {
      one: '1 email keeps the old address, because it was sent with Follow clicks off.',
      other: `${shown} emails keep the old address, because they were sent with Follow clicks off.`,
    }),
  fixed: 'Link fixed',
  newLink: 'New',
  oldLink: 'Old',
  numbers: (people: number, peopleShown: string, clicks: number, clicksShown: string) =>
    `${plural('en', people, { one: '1 person', other: `${peopleShown} people` })}, ${plural('en', clicks, { one: '1 click', other: `${clicksShown} clicks` })}`,
};

const nl: typeof en = {
  fix: 'Link herstellen',
  fixThis: (link) => `Link ${link} herstellen`,
  intro:
    'Het werkt meteen voor iedereen die erop klikt, ook in e-mails die al eerder aankwamen. Nieuwe e-mails krijgen het nieuwe adres ook.',
  now: 'Adres nu',
  people: (count, shown) =>
    count
      ? plural('nl', count, {
          one: '1 persoon klikte op dit adres.',
          other: `${shown} mensen klikten op dit adres.`,
        })
      : 'Nog niemand klikte op dit adres.',
  address: 'Nieuw adres',
  wasBefore: 'Dit is het oude adres. Sla het op om het herstel ongedaan te maken.',
  inDraft: 'Wil je dit ook in het concept wijzigen?',
  draftYes: 'Ja',
  draftYesText: 'De andere wijzigingen in het concept worden niet gepubliceerd.',
  draftNo: 'Nee',
  draftNoText: 'Het concept houdt het oude adres.',
  noChoice: 'Kies ja of nee.',
  note: 'Link hersteld',
  notSaved: 'Vocator kon je concept niet opslaan. Ga naar het concept en probeer het opnieuw.',
  onlyNew: 'Alleen nieuwe e-mails krijgen het nieuwe adres',
  onlyNewText:
    'De e-mails die je verstuurde hadden Klikken volgen uit, dus hun links houden het oude adres.',
  empty: 'Vul het nieuwe adres in.',
  same: 'De link gaat al naar dit adres.',
  places: 'Waar je het herstelt',
  placesHint: 'Dit adres staat vaker in de e-mail. Vink de plekken uit die goed zijn.',
  noPlaces: 'Vink minstens één plek aan.',
  place: (kind, label) =>
    ({
      button: label ? `Knop “${label}”` : 'Knop zonder tekst',
      picture: label ? `Afbeelding “${label}”` : 'Afbeelding zonder alt-tekst',
      text: label ? `Tekst “${label}”` : 'Link zonder tekst',
      plain: 'Alleen in de platte tekst van de e-mail',
    })[kind],
  nth: (place, nth) => `${place} (${nth})`,
  inPattern: (names) => `In het gesynchroniseerde patroon ${names}`,
  notInPattern: (names) =>
    `In het gesynchroniseerde patroon ${names}. Om de link daar te herstellen, heb je toestemming nodig om patronen te bewerken.`,
  allInPattern: 'Je kunt deze link niet herstellen',
  allInPatternText: (names) =>
    `De link staat in het gesynchroniseerde patroon ${names}. Om de link te herstellen, heb je toestemming nodig om patronen te bewerken.`,
  next: 'Volgende',
  fixPattern: (name) => `Patroon ${name} ook wijzigen?`,
  fixPatterns: 'Deze patronen ook wijzigen?',
  patternText:
    'Deze link staat in een gesynchroniseerd patroon. Als je de link herstelt, verandert het patroon overal.',
  patternName: (name) => `Patroon ${name}`,
  changeToo: 'Deze veranderen mee:',
  emails: 'E-mails',
  pages: 'Landingspagina’s',
  changeNothing: 'Er verandert geen andere e-mail of landingspagina mee.',
  inPatternDraft: (name) => `Wil je dit ook in het concept van het patroon ${name} wijzigen?`,
  notPages:
    'Dit patroon staat op een gepubliceerde landingspagina. Om het te wijzigen, heb je toestemming nodig om landingspagina’s te bewerken.',
  fixEverywhere: 'Overal herstellen',
  notFollowed: 'Je kunt deze link niet herstellen',
  notFollowedText:
    'Deze e-mails zijn verstuurd met Klikken volgen uit, dus de link gaat rechtstreeks naar de website.',
  someNotFollowed: (count, shown) =>
    plural('nl', count, {
      one: '1 e-mail houdt het oude adres, omdat die is verstuurd met Klikken volgen uit.',
      other: `${shown} e-mails houden het oude adres, omdat ze zijn verstuurd met Klikken volgen uit.`,
    }),
  fixed: 'Link hersteld',
  newLink: 'Nieuw',
  oldLink: 'Oud',
  numbers: (people, peopleShown, clicks, clicksShown) =>
    `${plural('nl', people, { one: '1 persoon', other: `${peopleShown} mensen` })}, ${plural('nl', clicks, { one: '1 klik', other: `${clicksShown} klikken` })}`,
};

export const fixLinkWords = { en, nl };
