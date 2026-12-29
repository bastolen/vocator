import { findDateOrder, type DateOrder } from '../../../server/src/import-values.ts';

/** What a column can go to: a main field such as `email`, or `field:city`. */
export interface Target {
  value: string;
  title: string;
  /** The title in the other language, because a file is not always in the one of the reader. */
  also?: string;
}

/** What other programs call the main fields, in small letters without spaces and signs. */
const alsoCalled: Record<string, string[]> = {
  email: ['email', 'emailaddress', 'mail', 'emailadres', 'mailadres'],
  firstName: ['firstname', 'givenname', 'voornaam', 'roepnaam'],
  lastName: ['lastname', 'surname', 'familyname', 'achternaam', 'familienaam'],
  phone: ['phone', 'phonenumber', 'telephone', 'mobile', 'telefoon', 'telefoonnummer', 'mobiel'],
  externalId: ['externalid', 'externid', 'customernumber', 'customerid', 'klantnummer'],
  unsubscribed: [
    'unsubscribed',
    'unsubscribedat',
    'optout',
    'optedout',
    'uitgeschreven',
    'afgemeld',
  ],
  blocked: ['donotcontact', 'dnc', 'blocked', 'nietcontacteren', 'geblokkeerd'],
  'field:city': ['town', 'plaats', 'stad'],
  'field:birthdate': ['birthday', 'dateofbirth', 'dob', 'geboren', 'verjaardag'],
};

const simple = (text: string) =>
  text
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');

/** Fills in the columns with the title or the name of a field. Each field is used once. */
export function matchColumns(titles: string[], targets: Target[]) {
  const used = new Set<string>();
  return titles.map((title) => {
    const wanted = simple(title);
    if (!wanted) {
      return null;
    }
    const found = targets.find(
      ({ value, title, also = '' }) =>
        !used.has(value) &&
        [title, also, value.replace(/^field:/, ''), ...(alsoCalled[value] ?? [])].some(
          (name) => simple(name) === wanted,
        ),
    );
    if (found) {
      used.add(found.value);
    }
    return found?.value ?? null;
  });
}

/** A row with an email address or without any words is about a person already. */
export const looksLikeTitles = (row: string[] = []) =>
  row.some((cell) => /\p{L}/u.test(cell)) && !row.some((cell) => /\S@\S+\.\S/.test(cell));

/** How the dates in these columns are written. When it can be both, the day is usually first. */
export function guessDates(rows: string[][], columns: number[]): DateOrder {
  return findDateOrder(columns.flatMap((index) => rows.map((row) => row[index] ?? ''))) ?? 'day';
}
