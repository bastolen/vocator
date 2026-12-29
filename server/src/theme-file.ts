import { z } from 'zod';

import { Content, isGoodLink, PatternContent, Words } from './email-content.ts';
import { findCssMistake, type CssMistake } from './email-css.ts';
import { standardFonts, Theme, themeColors } from './email-style.ts';
import { remakeInTurn, type Remade } from './picture-file.ts';
import { sure } from './sure.ts';
import { readZip, ZipError, type ZipMistake } from './zip.ts';

/**
 * A theme is a zip file with `theme.json`, and optionally `theme.css`, emails to start from in
 * `templates/`, patterns in `patterns/` and pictures for both in `pictures/`. It never has code.
 */

const megabyte = 1024 * 1024;
/** The largest zip that someone can upload. */
export const mostBytes = 20 * megabyte;
const limits = { files: 200, each: 10 * megabyte, together: 40 * megabyte };
/** For `theme.json`, `theme.css` and each template. */
const mostText = megabyte;

/** What is wrong with a file. The screen has the words for it, see web/src/settings/theme-words.ts. */
export interface ThemeProblem {
  problem:
    | ZipMistake
    | 'no-theme'
    | 'unknown-file'
    | 'text-too-large'
    | 'not-text'
    | 'not-json'
    | 'missing'
    | 'type'
    | 'unknown-key'
    | 'too-small'
    | 'too-large'
    | 'choice'
    | 'not-color'
    | 'not-key'
    | 'wrong'
    | 'too-deep'
    | 'twice'
    | 'standard-font'
    | 'needs-color'
    | 'no-color'
    | 'no-font'
    | 'no-picture'
    | 'not-picture'
    | 'css'
    | 'bad-link'
    | 'code';
  file?: string;
  /** The way to the key in the file. A number is a place in a list, from 0. */
  at?: (string | number)[];
  /** What was wrong, or what it should be. */
  value?: string | number;
}

export class ThemeError extends Error {
  readonly status = 400;

  readonly code = 'theme-wrong';

  readonly issues: ThemeProblem[];

  constructor(issues: ThemeProblem[]) {
    const [{ file, at, problem }] = issues as [ThemeProblem];
    super(`The theme is not right. ${[file, at?.join('.'), problem].filter(Boolean).join(': ')}`);
    this.issues = issues.slice(0, 20);
  }
}

const Name = Words(200).pipe(z.string().trim().min(1));
const Category = Words(60).pipe(z.string().trim());
/** What people see of a pattern that is ready to use, also in other languages. */
export const AboutPattern = z.object({
  name: Name,
  names: z.record(z.string(), Name).optional(),
  category: Category.optional(),
  categories: z.record(z.string(), Category).optional(),
});
export type AboutPattern = z.infer<typeof AboutPattern>;

export interface ReadTheme {
  theme: Theme;
  css: string;
  /** Ready to store, with the ids that are in the templates and the patterns. */
  pictures: ({ id: string; name: string } & Remade)[];
  templates: { name: string; content: Content }[];
  patterns: { about: AboutPattern; content: PatternContent }[];
}

/** Reads and checks a whole theme. The pictures come last, because those take the most time. */
export async function readTheme(zip: Buffer): Promise<ReadTheme> {
  const files = withoutExtras(await unpack(zip));
  const problems: ThemeProblem[] = [];
  const templateFiles: string[] = [];
  const patternFiles: string[] = [];
  const pictures = new Map<string, Buffer>();
  for (const [file, bytes] of files) {
    if (/^pictures\/[^/]+\.(jpe?g|png|gif)$/i.test(file)) {
      pictures.set(file, bytes);
    } else if (/^templates\/[^/]+\.json$/.test(file)) {
      templateFiles.push(file);
    } else if (/^patterns\/[^/]+\.json$/.test(file)) {
      patternFiles.push(file);
    } else if (file !== 'theme.json' && file !== 'theme.css') {
      problems.push({ problem: 'unknown-file', file });
    }
  }
  if (!files.has('theme.json')) {
    problems.push({ problem: 'no-theme' });
  }
  // Then it is probably another kind of file, and the rest would only be noise.
  if (problems.length) {
    throw new ThemeError(problems);
  }

  const readText = (file: string) => {
    const bytes = sure(files.get(file));
    if (bytes.length > mostText) {
      problems.push({ problem: 'text-too-large', file, value: mostText / megabyte });
      return;
    }
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      problems.push({ problem: 'not-text', file });
    }
  };
  const readJson = (file: string): unknown => {
    const text = readText(file);
    if (text === undefined) {
      return;
    }
    try {
      const json: unknown = JSON.parse(text);
      if (typeof json === 'object' && json) {
        return json;
      }
      problems.push({ problem: 'not-json', file });
    } catch (error) {
      const line = /line (\d+)/.exec((error as Error).message)?.[1];
      problems.push({ problem: 'not-json', file, ...(line && { value: Number(line) }) });
    }
  };

  const theme = checkTheme(readJson('theme.json'), problems);
  const css = files.has('theme.css') ? (readText('theme.css') ?? '') : '';
  const mistake = findCssMistake(css);
  if (mistake) {
    problems.push({ problem: 'css', file: 'theme.css', value: sayMistake(mistake) });
  }

  const templates = templateFiles.toSorted().map((file) => {
    const json = readJson(file);
    if (json) {
      checkTemplate(json, file, theme, pictures, problems);
    }
    return { file, json };
  });
  const patterns = patternFiles.toSorted().flatMap((file) => {
    const json = readJson(file);
    const pattern = json ? readPattern(json, file, theme, pictures, problems) : undefined;
    return pattern ? [pattern] : [];
  });
  if (!theme || problems.length) {
    throw new ThemeError(problems);
  }

  const made = new Map<string, ReadTheme['pictures'][number]>();
  for (const [file, bytes] of pictures) {
    const picture = await remakeInTurn(bytes).catch((error) => {
      // What is wrong with the picture itself is a mistake with a status.
      if (!(error as { status?: number }).status) {
        throw error;
      }
      throw new ThemeError([{ problem: 'not-picture', file }]);
    });
    const name = file.replace(/^pictures\/|\.\w+$/g, '').slice(0, 200);
    made.set(file, { id: crypto.randomUUID(), name, ...picture });
  }
  const idOf = (path: string) => sure(made.get(path)).id;
  return {
    theme,
    css,
    pictures: [...made.values()],
    templates: templates.map(({ file, json }) => ({
      name: nameOf(file),
      content: Content.parse(prepare(json, idOf)),
    })),
    patterns: patterns.map(({ about, json }) => ({
      about,
      content: PatternContent.parse(prepare(json, idOf)),
    })),
  };
}

async function unpack(zip: Buffer) {
  try {
    return await readZip(zip, limits);
  } catch (error) {
    if (!(error instanceof ZipError)) {
      throw error;
    }
    const { mistake, file, limit } = error;
    const value = limit && limit >= megabyte ? limit / megabyte : limit;
    throw new ThemeError([{ problem: mistake, ...(file && { file }), ...(value && { value }) }]);
  }
}

/**
 * Leaves out what a computer adds by itself, and the folder around everything that a Mac and Windows
 * make when someone packs the folder in place of what is in it.
 */
function withoutExtras(files: Map<string, Buffer>) {
  const own = [...files].filter(
    ([file]) => !/^__MACOSX\/|(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini)$/.test(file),
  );
  const folder = own.find(([file]) => /^[^/]+\/theme\.json$/.test(file))?.[0].split('/')[0];
  const isAround = folder && own.every(([file]) => file.startsWith(`${folder}/`));
  return new Map(
    own.map(([file, bytes]) => [isAround ? file.slice(folder.length + 1) : file, bytes]),
  );
}

function checkTheme(json: unknown, problems: ThemeProblem[]) {
  if (json === undefined) {
    return;
  }
  const file = 'theme.json';
  const { data: theme, error } = Theme.safeParse(json);
  if (error) {
    return void problems.push(...toProblems(error, json, file));
  }
  findExtra(json, theme, file, [], problems);

  for (const list of ['colors', 'fonts', 'classes'] as const) {
    const keys = theme[list]?.map(({ key }) => key) ?? [];
    keys.forEach((key, index) => {
      const at = [list, index, 'key'];
      if (keys.indexOf(key) !== index) {
        problems.push({ problem: 'twice', file, at, value: key });
      }
      if (list === 'fonts' && isStandard(key)) {
        problems.push({ problem: 'standard-font', file, at, value: key });
      }
    });
  }
  for (const value of themeColors) {
    if (!theme.colors.some(({ key }) => key === value)) {
      problems.push({ problem: 'needs-color', file, at: ['colors'], value });
    }
  }
  checkValues(theme.style, file, ['style'], theme, problems);
  checkValues(theme.forms, file, ['forms'], theme, problems);
  return theme;
}

const isStandard = (font: string) => Object.hasOwn(standardFonts, font);
const sayMistake = ({ line, detail }: CssMistake) => `Line ${line}: ${detail}`;

function checkTemplate(
  json: unknown,
  file: string,
  theme: Theme | undefined,
  pictures: Map<string, Buffer>,
  problems: ThemeProblem[],
) {
  checkBlocks(json, Content, file, theme, pictures, problems);
}

/** A pattern has its name in the file, and otherwise only blocks. */
export function readPattern(
  file: unknown,
  path: string,
  theme: Theme | undefined,
  pictures: Map<string, Buffer>,
  problems: ThemeProblem[],
) {
  const { name, names, category, categories, ...json } = file as Record<string, unknown>;
  const given = Object.fromEntries(
    Object.entries({ name, names, category, categories }).filter(
      ([, value]) => value !== undefined,
    ),
  );
  const { data: about, error } = AboutPattern.safeParse(given);
  if (error) {
    problems.push(...toProblems(error, given, path));
  }
  const content = checkBlocks(json, PatternContent, path, theme, pictures, problems);
  if (content && !content.blocks.length) {
    problems.push({ problem: 'missing', file: path, at: ['blocks', 0] });
  }
  return about && content && { about, json, content };
}

function checkBlocks<Kind extends typeof Content | typeof PatternContent>(
  json: unknown,
  kind: Kind,
  file: string,
  theme: Theme | undefined,
  pictures: Map<string, Buffer>,
  problems: ThemeProblem[],
): z.infer<Kind> | undefined {
  if (isTooDeep(json)) {
    return void problems.push({ problem: 'too-deep', file });
  }
  if ('mjml' in (json as object)) {
    return void problems.push({ problem: 'code', file, at: ['mjml'] });
  }
  // Vocator fills this in itself.
  if ('theme' in (json as object)) {
    return void problems.push({ problem: 'unknown-key', file, at: ['theme'] });
  }
  // The pictures have no ids yet, so any will do for the check.
  const ready = prepare(json, (path, at) => {
    if (!pictures.has(path)) {
      problems.push({ problem: 'no-picture', file, at, value: path });
    }
    return crypto.randomUUID();
  });
  const { data, error } = kind.safeParse(ready);
  if (error) {
    return void problems.push(...toProblems(error, ready, file));
  }
  // Zod leaves out keys that it does not know, but a designer has to hear about a typing mistake.
  findExtra(ready, data, file, [], problems);
  // Patterns are in the Vocator where someone made them, and not in a file.
  data.blocks.forEach(({ type }, index) => {
    if (type === 'pattern') {
      problems.push({ problem: 'wrong', file, at: ['blocks', index, 'type'] });
    }
  });
  // Without a theme, nothing is known about its names.
  if (theme) {
    checkValues(data, file, [], theme, problems);
  }
  return data as z.infer<Kind>;
}

/** So the functions below, which call themselves, cannot run out of room. */
function isTooDeep(json: unknown) {
  let level = [json];
  for (let depth = 0; level.length; depth++) {
    if (depth > 30) {
      return true;
    }
    level = level.flatMap((value) =>
      typeof value === 'object' && value ? Object.values(value) : [],
    );
  }
  return false;
}

type Path = (string | number)[];

/** Puts ids in the place of the paths of pictures, and gives every block a new id. */
export function prepare(
  json: unknown,
  idOf: (path: string, at: Path) => string,
  at: Path = [],
): unknown {
  if (Array.isArray(json)) {
    return json.map((value, index) => prepare(value, idOf, [...at, index]));
  }
  if (typeof json !== 'object' || !json) {
    return json;
  }
  const isBlock = at.at(-2) === 'blocks';
  return {
    ...Object.fromEntries(
      Object.entries(json).map(([key, value]) => [
        key,
        key === 'picture' && typeof value === 'string'
          ? idOf(value.normalize('NFC'), [...at, key])
          : prepare(value, idOf, [...at, key]),
      ]),
    ),
    ...(isBlock && { id: crypto.randomUUID() }),
  };
}

/** The keys that are not in what Zod made of it. */
function findExtra(raw: unknown, known: unknown, file: string, at: Path, problems: ThemeProblem[]) {
  if (typeof raw !== 'object' || !raw || typeof known !== 'object' || !known) {
    return;
  }
  // Of an older cover, `openCover` puts everything in another place.
  if ('type' in raw && raw.type === 'cover' && !('blocks' in raw)) {
    return;
  }
  for (const [key, value] of Object.entries(raw)) {
    const path = [...at, Array.isArray(raw) ? Number(key) : key];
    if (!Object.hasOwn(known, key)) {
      problems.push({ problem: 'unknown-key', file, at: path });
    } else {
      findExtra(value, known[key as keyof typeof known], file, path, problems);
    }
  }
}

const colorKeys = [
  ...['color', 'linkColor', 'background', 'contentBackground', 'containerBackground'],
  'borderColor',
];

/** Looks for names that the theme does not have, and for links that are not safe. */
function checkValues(
  value: unknown,
  file: string,
  at: Path,
  theme: Theme,
  problems: ThemeProblem[],
) {
  if (typeof value !== 'object' || !value) {
    return;
  }
  for (const [name, inside] of Object.entries(value)) {
    // Only a plugin knows what is in the settings of its block.
    if (name === 'settings') {
      continue;
    }
    const path = [...at, Array.isArray(value) ? Number(name) : name];
    if (typeof inside !== 'string') {
      checkValues(inside, file, path, theme, problems);
      continue;
    }
    const add = (problem: ThemeProblem['problem'], value = inside) =>
      problems.push({ problem, file, at: path, value });
    const isMissing = (list: { key: string }[]) => !list.some(({ key }) => key === inside);
    if (colorKeys.includes(name) && !inside.startsWith('#') && isMissing(theme.colors)) {
      add('no-color');
    }
    if (name === 'font' && !isStandard(inside) && isMissing(theme.fonts)) {
      add('no-font');
    }
    if (name === 'link' && inside.trim() && !isGoodLink(inside.trim())) {
      add('bad-link');
    }
  }
}

/** Says in a few words what Zod found, because its own texts are for programmers. */
function toProblems({ issues }: z.ZodError, json: unknown, file: string): ThemeProblem[] {
  return issues.flatMap((issue): ThemeProblem[] => {
    const at = issue.path as Path;
    const found = at.reduce<unknown>(
      (value, key) => (value as Record<string, unknown>)?.[key],
      json,
    );
    const place = { file, at };
    if (issue.code === 'unrecognized_keys') {
      return issue.keys.map((key) => ({ problem: 'unknown-key', file, at: [...at, key] }));
    }
    if (found === undefined) {
      return [{ problem: 'missing', ...place }];
    }
    if (issue.code === 'custom' && issue.params) {
      return [{ problem: 'css', ...place, value: issue.message }];
    }
    if (issue.code === 'invalid_type') {
      return [{ problem: 'type', ...place, value: issue.expected }];
    }
    // Of a text, it is the length.
    if (issue.code === 'too_small' && issue.origin === 'number') {
      return [{ problem: 'too-small', ...place, value: Number(issue.minimum) }];
    }
    if (issue.code === 'too_big' && issue.origin === 'number') {
      return [{ problem: 'too-large', ...place, value: Number(issue.maximum) }];
    }
    if (issue.code === 'invalid_value') {
      return [{ problem: 'choice', ...place, value: issue.values.join(', ') }];
    }
    const key = String(at.at(-1));
    if (key === 'value' || colorKeys.includes(key)) {
      return [{ problem: 'not-color', ...place }];
    }
    return [{ problem: key === 'key' ? 'not-key' : 'wrong', ...place }];
  });
}

/** `templates/thank-you.json` becomes "Thank you". */
function nameOf(file: string) {
  const words = file
    .replace(/^templates\/|\.json$/g, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  return words ? sure(words[0]).toUpperCase() + words.slice(1) : 'Template';
}
