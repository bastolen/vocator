/**
 * How Vocator compares what someone types with a name. The browser uses this too, so nothing in here
 * needs the server.
 */

/** Letters that Unicode does not see as another letter with an accent. */
const letters: Record<string, string> = {
  ...{ ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ħ: 'h', ı: 'i' },
  // The end of a Greek word has its own s.
  ς: 'σ',
};
const others = new RegExp(`[${Object.keys(letters).join('')}]`, 'g');
/**
 * The accents of Latin, Greek and Cyrillic, and the vowel marks that Hebrew and Arabic can leave out.
 * In other writing, such as Hindi and Japanese, a mark makes another sound, so it has to stay.
 */
const accents = /[\u0300-\u036f\u0591-\u05bd\u05bf-\u05c7\u064b-\u0655\u0670]/g;

/** Without capitals and accents. `search_text` in the database does the same. */
export const plainText = (text: string) =>
  text
    .normalize('NFKD')
    .replace(accents, '')
    .toLowerCase()
    .replace(others, (letter) => letters[letter] ?? letter)
    .normalize('NFC');

const isLetter = (character: string | undefined) => /[\p{L}\p{N}\p{M}]/u.test(character ?? '');

/** The words of a search, without capitals and accents. What has no letter or number is no word. */
export const searchWords = (typed: string) => [
  ...new Set(plainText(typed).split(/\s+/).filter(isLetter)),
];

/** Results come from the second letter on. */
export const isEnough = (typed: string) => {
  const words = searchWords(typed);
  return words.length > 0 && [...words.join('')].length > 1;
};

/** From three letters on, a word can be anywhere in a text. A shorter one has to be the start of a word. */
export const isShort = (word: string) => [...word].length < 3;

/** Where a word is in a text, or -1. Both are without capitals and accents. */
function placeOf(word: string, text: string, from = 0) {
  let at = text.indexOf(word, from);
  while (isShort(word) && at > 0 && isLetter(text[at - 1])) {
    at = text.indexOf(word, at + 1);
  }
  return at;
}

/** Whether every word is in one of these texts. */
export function hasWords(words: string[], ...texts: (string | null | undefined)[]) {
  const plain = texts.map((text) => plainText(text ?? ''));
  return words.every((word) => plain.some((text) => placeOf(word, text) >= 0));
}

/** The digits, when someone typed (a part of) a phone number and nothing else. */
export function phoneDigits(typed: string) {
  const digits = typed.replace(/\D/g, '');
  return digits.length > 2 && /^[\d\s()+./-]+$/.test(typed) ? digits : undefined;
}

export interface Ranked {
  title: string;
  /** The title in other languages, by their code. */
  titles?: Record<string, string>;
  /** What finds this one and nothing else, such as an email address or an ID. */
  exact?: (string | null | undefined)[];
}

/**
 * How well something fits what someone typed. Lower is better: 0 is exactly it, 1 starts with it, and 2
 * has a word that starts with each word. The rest only has them somewhere.
 */
export function rankOf(typed: string, { title, titles = {}, exact = [] }: Ranked) {
  const names = [title, ...Object.values(titles)];
  return Math.min(...names.map((name) => rankOfName(typed, name, exact)));
}

function rankOfName(typed: string, title: string, exact: (string | null | undefined)[]) {
  const wanted = plainText(typed.trim()).replace(/\s+/g, ' ');
  const name = plainText(title);
  if (name === wanted || exact.some((one) => one && plainText(one) === wanted)) {
    return 0;
  }
  if (name.startsWith(wanted)) {
    return 1;
  }
  const starts = name.split(/[^\p{L}\p{N}\p{M}]+/u);
  return searchWords(typed).every((word) => starts.some((start) => start.startsWith(word))) ? 2 : 3;
}

/** The best first. What fits as well stays in the order of the names. */
export function byRank<Item extends Ranked>(typed: string, items: Item[]) {
  return items
    .map((item) => ({ item, rank: rankOf(typed, item) }))
    .toSorted(
      (one, other) => one.rank - other.rank || one.item.title.localeCompare(other.item.title),
    );
}

/**
 * The parts of a text that match, as where each starts and ends. Letters can become more or fewer when
 * the accents go, so this remembers which letter each one came from.
 */
export function findMarks(typed: string, text: string): [start: number, end: number][] {
  let plain = '';
  const from: number[] = [];
  const digits: { text: string; from: number[] } = { text: '', from: [] };
  let index = 0;
  for (const character of text) {
    const simple = plainText(character);
    plain += simple;
    from.push(...Array.from({ length: simple.length }, () => index));
    if (/\d/.test(character)) {
      digits.text += character;
      digits.from.push(index);
    }
    index += character.length;
  }
  const found: [number, number][] = [];
  const add = (places: number[], at: number, length: number) => {
    const last = places[at + length - 1] ?? 0;
    // An accent of its own belongs to the letter before it.
    let end = last + String.fromCodePoint(text.codePointAt(last) ?? 0).length;
    while (/\p{M}/u.test(text[end] ?? '')) {
      end++;
    }
    found.push([places[at] ?? 0, end]);
  };
  for (const word of searchWords(typed)) {
    for (let at = placeOf(word, plain); at >= 0; at = placeOf(word, plain, at + word.length)) {
      add(from, at, word.length);
    }
  }
  // 06 12 also finds 0612 and +31 6 12, where only the 0 is different.
  const phone = phoneDigits(typed);
  if (phone && !found.length) {
    const word = [phone, phone.replace(/^0+/, '')].find(
      (one) => one.length > 2 && digits.text.includes(one),
    );
    if (word) {
      add(digits.from, digits.text.indexOf(word), word.length);
    }
  }
  return joinMarks(found);
}

/** Two words can match the same letters. */
function joinMarks(marks: [number, number][]) {
  const joined: [number, number][] = [];
  for (const [start, end] of marks.toSorted(([one], [other]) => one - other)) {
    const last = joined.at(-1);
    if (last && start <= last[1]) {
      last[1] = Math.max(last[1], end);
    } else {
      joined.push([start, end]);
    }
  }
  return joined;
}
