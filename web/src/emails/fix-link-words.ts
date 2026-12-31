import { plural } from '@vocator/ui-kit';

type Kind = 'button' | 'picture' | 'text' | 'plain';

const en = {
  fix: 'Fix link',
  fixThis: (link: string) => `Fix link ${link}`,
  intro:
    'It works right away for everyone who clicks it, also in emails that arrived earlier. The draft keeps the old address.',
  now: 'Address now',
  people: (count: number, shown: string) =>
    count
      ? plural('en', count, {
          one: '1 person clicked this address.',
          other: `${shown} people clicked this address.`,
        })
      : 'Nobody clicked this address yet.',
  address: 'New address',
  wasBefore: 'This is the address in the email. Save it to undo the fix.',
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
  inPattern: 'In a synced pattern. This link cannot be fixed yet.',
  allInPattern: 'This link cannot be fixed yet',
  allInPatternText:
    'It is in a synced pattern. For new emails, change the address in the pattern and publish it.',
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
    'Het werkt meteen voor iedereen die erop klikt, ook in e-mails die al eerder aankwamen. Het concept houdt het oude adres.',
  now: 'Adres nu',
  people: (count, shown) =>
    count
      ? plural('nl', count, {
          one: '1 persoon klikte op dit adres.',
          other: `${shown} mensen klikten op dit adres.`,
        })
      : 'Nog niemand klikte op dit adres.',
  address: 'Nieuw adres',
  wasBefore: 'Dit is het adres in de e-mail. Sla het op om het herstel ongedaan te maken.',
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
  inPattern: 'In een gesynchroniseerd patroon. Deze link kun je nog niet herstellen.',
  allInPattern: 'Je kunt deze link nog niet herstellen',
  allInPatternText:
    'De link staat in een gesynchroniseerd patroon. Wijzig voor nieuwe e-mails het adres in het patroon en publiceer het.',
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
