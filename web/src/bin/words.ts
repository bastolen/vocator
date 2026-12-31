import { plural } from '@vocator/ui-kit';

/** What Vocator itself puts in the bin. Plugins bring the names of theirs. */
interface KindName {
  title: string;
  /** In a sentence, before its name. */
  the: string;
  one: string;
  other: string;
  /** What goes away with it, before someone deletes it for good. */
  erase: string;
}

const en = {
  title: 'Bin',
  intro: (days: string) =>
    `What you delete stays here for ${days} days. Until then you can restore it, with everything that belongs to it.`,
  /** In the menu of a list. */
  open: 'Open bin',
  more: 'More',
  search: 'Search by name',
  kind: 'Kind',
  allKinds: 'All kinds',
  name: 'Name',
  deleted: 'Deleted',
  left: 'Time left',
  found: (count: number, shown: string) =>
    plural('en', count, { one: `${shown} item`, other: `${shown} items` }),
  days: (count: number, shown: string) =>
    count < 1
      ? 'Less than a day'
      : plural('en', count, { one: `${shown} day left`, other: `${shown} days left` }),
  empty: 'The bin is empty',
  emptyText: (days: string) => `What you delete stays here for ${days} days.`,
  notFound: 'Nothing found',
  notFoundText: 'Search for another name, or choose another kind.',
  restore: 'Restore',
  restored: (name: string) => `${name} is restored`,
  renamed: (name: string) => `The old name was taken, so it is called ${name} now.`,
  erase: 'Delete for good',
  eraseQuestion: (name: string) => `Delete ${name} for good?`,
  erased: (name: string) => `${name} is deleted for good`,
  eraseText: 'It goes away with everything that belongs to it.',
  noUndo: 'You cannot undo this.',
  inBin: 'In the bin',
  addressQuestion: (name: string) => `Restore ${name} with another address?`,
  addressTaken: (address: string) =>
    `Another landing page has the address ${address} now. So this one gets a number behind its address, and it is not published. You can choose another address and publish it again.`,
  fileTaken: (address: string) =>
    `Another file has the address ${address} now. So this one gets a number behind its address. Whatever had this file goes on with the other one.`,
  noAlt: 'No alt text',
  look: 'Open',
  newTab: 'opens in a new tab',
  kinds: {
    email: {
      ...{ title: 'Email', the: 'the email', one: 'email', other: 'emails' },
      erase:
        'The draft, all versions and the results go away. The timeline of contacts still shows what they got. Links that you fixed after sending open their old address again.',
    },
    form: {
      ...{ title: 'Form', the: 'the form', one: 'form', other: 'forms' },
      erase:
        'The draft, the published version and all entries go away. The contacts stay, and so does what the form changed in them.',
    },
    page: {
      ...{ title: 'Landing page', the: 'the landing page' },
      ...{ one: 'landing page', other: 'landing pages' },
      erase: 'The draft, the published version and the views go away.',
    },
    campaign: {
      ...{ title: 'Campaign', the: 'the campaign', one: 'campaign', other: 'campaigns' },
      erase: 'All versions and the results go away. The timeline of contacts stays.',
    },
    segment: {
      ...{ title: 'Segment', the: 'the segment', one: 'segment', other: 'segments' },
      erase: 'The rules go away, and so does who was in it and when. The contacts themselves stay.',
    },
    pattern: {
      ...{ title: 'Pattern', the: 'the pattern', one: 'pattern', other: 'patterns' },
      erase: 'Whatever has its blocks keeps them as normal blocks.',
    },
    theme: {
      ...{ title: 'Theme', the: 'the theme', one: 'theme', other: 'themes' },
      erase: 'Its templates and patterns go away. What uses this theme keeps its look.',
    },
    template: {
      ...{ title: 'Template', the: 'the template', one: 'template', other: 'templates' },
      erase: 'Emails made from this template stay as they are.',
    },
    file: {
      ...{ title: 'File', the: 'the file', one: 'file', other: 'files' },
      erase: 'What still has it cannot show it any more.',
    },
    field: {
      ...{ title: 'Contact field', the: 'the contact field' },
      ...{ one: 'contact field', other: 'contact fields' },
      erase: 'The values of all contacts go away.',
    },
  } as Record<string, KindName>,
};

const nl: typeof en = {
  title: 'Prullenbak',
  intro: (days) =>
    `Wat je verwijdert, blijft hier ${days} dagen staan. Tot die tijd kun je het terugzetten, met alles wat erbij hoort.`,
  open: 'Prullenbak openen',
  more: 'Meer',
  search: 'Zoeken op naam',
  kind: 'Soort',
  allKinds: 'Alle soorten',
  name: 'Naam',
  deleted: 'Verwijderd',
  left: 'Resterende tijd',
  found: (count, shown) => plural('nl', count, { one: `${shown} item`, other: `${shown} items` }),
  days: (count, shown) =>
    count < 1
      ? 'Minder dan een dag'
      : plural('nl', count, { one: `Nog ${shown} dag`, other: `Nog ${shown} dagen` }),
  empty: 'De prullenbak is leeg',
  emptyText: (days) => `Wat je verwijdert, blijft hier ${days} dagen staan.`,
  notFound: 'Niets gevonden',
  notFoundText: 'Zoek op een andere naam, of kies een andere soort.',
  restore: 'Terugzetten',
  restored: (name) => `${name} is teruggezet`,
  renamed: (name) => `De oude naam was al in gebruik, dus de naam is nu ${name}.`,
  erase: 'Definitief verwijderen',
  eraseQuestion: (name) => `${name} definitief verwijderen?`,
  erased: (name) => `${name} is definitief verwijderd`,
  eraseText: 'Alles wat erbij hoort, verdwijnt ook.',
  noUndo: 'Je kunt dit niet ongedaan maken.',
  inBin: 'In de prullenbak',
  addressQuestion: (name) => `${name} terugzetten met een ander adres?`,
  addressTaken: (address) =>
    `Een andere landingspagina heeft nu het adres ${address}. Daarom krijgt deze een nummer achter het adres, en is de pagina niet gepubliceerd. Je kunt een ander adres kiezen en de pagina opnieuw publiceren.`,
  fileTaken: (address) =>
    `Een ander bestand heeft nu het adres ${address}. Daarom krijgt dit bestand een nummer achter het adres. Waar dit bestand stond, blijft het andere staan.`,
  noAlt: 'Geen alt-tekst',
  look: 'Openen',
  newTab: 'opent in een nieuw tabblad',
  kinds: {
    email: {
      ...{ title: 'E-mail', the: 'de e-mail', one: 'e-mail', other: 'e-mails' },
      erase:
        'Het concept, alle versies en de resultaten verdwijnen. In de tijdlijn van contacten blijft staan wat ze kregen. Links die je na het versturen hebt hersteld, openen weer hun oude adres.',
    },
    form: {
      ...{ title: 'Formulier', the: 'het formulier', one: 'formulier', other: 'formulieren' },
      erase:
        'Het concept, de gepubliceerde versie en alle inzendingen verdwijnen. De contacten blijven, met wat het formulier bij hen heeft gewijzigd.',
    },
    page: {
      ...{ title: 'Landingspagina', the: 'de landingspagina' },
      ...{ one: 'landingspagina', other: 'landingspagina’s' },
      erase: 'Het concept, de gepubliceerde versie en de weergaven verdwijnen.',
    },
    campaign: {
      ...{ title: 'Campagne', the: 'de campagne', one: 'campagne', other: 'campagnes' },
      erase: 'Alle versies en de resultaten verdwijnen. De tijdlijn van contacten blijft.',
    },
    segment: {
      ...{ title: 'Segment', the: 'het segment', one: 'segment', other: 'segmenten' },
      erase: 'De regels verdwijnen, en ook wie er wanneer in zat. De contacten zelf blijven.',
    },
    pattern: {
      ...{ title: 'Patroon', the: 'het patroon', one: 'patroon', other: 'patronen' },
      erase: 'Waar de blokken ervan staan, blijven ze staan als gewone blokken.',
    },
    theme: {
      ...{ title: 'Thema', the: 'het thema', one: 'thema', other: 'thema’s' },
      erase:
        'De templates en patronen ervan verdwijnen. Wat dit thema gebruikt, houdt dezelfde opmaak.',
    },
    template: {
      ...{ title: 'Template', the: 'de template', one: 'template', other: 'templates' },
      erase: 'E-mails die met deze template zijn gemaakt, blijven zoals ze zijn.',
    },
    file: {
      ...{ title: 'Bestand', the: 'het bestand', one: 'bestand', other: 'bestanden' },
      erase: 'Waar het nog staat, kan het niet meer worden getoond.',
    },
    field: {
      ...{ title: 'Contactveld', the: 'het contactveld' },
      ...{ one: 'contactveld', other: 'contactvelden' },
      erase: 'De waarden van alle contacten verdwijnen.',
    },
  },
};

export const binWords = { en, nl };

/** What the activity log keeps about a kind. The title is only there for one of a plugin. */
interface KindInLog {
  kind?: unknown;
  title?: unknown;
  titles?: unknown;
}

const titleIn = (language: 'en' | 'nl', { title, titles }: KindInLog) => {
  const own = (titles as Record<string, string> | undefined)?.[language];
  return own ?? (typeof title === 'string' ? title : '');
};

/** Such as "the email", and "Card" for a kind of a plugin. */
export const theKind = (language: 'en' | 'nl', details: KindInLog) =>
  binWords[language].kinds[String(details.kind)]?.the ?? titleIn(language, details);

/** Such as "3 emails, 1 template", for what the command deleted for good. */
export function countKinds(language: 'en' | 'nl', counts: unknown) {
  const each = Array.isArray(counts) ? (counts as (KindInLog & { count: number })[]) : [];
  return each
    .map((entry) => {
      const known = binWords[language].kinds[String(entry.kind)];
      const shown = new Intl.NumberFormat(language).format(entry.count);
      return known
        ? plural(language, entry.count, {
            one: `${shown} ${known.one}`,
            other: `${shown} ${known.other}`,
          })
        : `${titleIn(language, entry)} (${shown})`;
    })
    .join(', ');
}
