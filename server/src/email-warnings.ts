import type { Kysely } from 'kysely';

import type { Database, EmailWarning, EmailToCheck } from '@vocator/plugin-kit/server';

import { followedLink, withPixel } from './email-clicks.ts';
import {
  dataFields,
  everyBlock,
  fieldInText,
  websiteField,
  type Block,
  type Content,
  type Person,
} from './email-content.ts';
import { followingOf, type OpensWay } from './email-following.ts';
import { asTag, fill, fillHtml, linksIn, websiteIn, type Pieces } from './email-render.ts';
import type { Finished } from './finished-html.ts';
import { questionsIn } from './form-content.ts';
import { linksFor, viewLink } from './merge-sources.ts';
import { nowCalled } from './old-fields.ts';
import { needsLine, withLine } from './unsubscribe-line.ts';
import { unsubscribeLink, type Line } from './unsubscribe-text.ts';
import type { EmailKind } from './unsubscribing.ts';
import { within } from './within.ts';

/** Gmail cuts off an email at about 102 KB. A long name can make one a little larger than this. */
export const mostForGmail = 100 * 1024;

/** What someone has to see before they publish an email. They can always publish it anyway. */
export type PublishWarning = {
  /** What to send along when publishing, to say that someone saw it. */
  keys: string[];
} & (
  | { kind: 'no-default'; fields: { field: string; at: string }[] }
  | { kind: 'too-large'; size: number; at: string }
  /** Whoever sends one of these forms can choose the website of a link. */
  | { kind: 'open-link'; field: string; forms: string[]; at: string }
  | { kind: 'plugin'; plugin: string; text: string; texts?: Record<string, string>; at: string }
);

/** Looks at an email for a plugin. */
export interface EmailCheck {
  key: string;
  /** The name of the plugin. */
  plugin: string;
  check: (email: EmailToCheck) => EmailWarning | undefined | Promise<EmailWarning | undefined>;
}

interface Made extends Finished {
  kind: EmailKind;
  /** As someone wrote it. */
  draft: Content;
}

/** What an email gets when it goes out, besides its details of a contact. */
export interface Surroundings {
  publicUrl: string;
  line: Line;
  following: { opens: OpensWay };
  /** The made-up person of previews. */
  sample: Person;
  /** The published forms that fill in a merge tag, by its id. */
  forms: Map<string, { id: string; name: string }[]>;
}

/** The warnings of Vocator itself. `blocks` also has what is in the synced patterns. */
export function findWarnings(
  made: Made,
  blocks: Block[],
  surroundings: Surroundings,
): PublishWarning[] {
  const { draft } = made;
  const inSubject = draft.subject.map((part) => (part.type === 'text' ? part.text : part));
  const fields = [...new Set([inSubject, made.html, made.plain].flatMap(withoutDefault))];
  const websites = new Set(
    linksIn(made).flatMap(({ address }) => nowCalled(websiteIn(address)?.field ?? '') || []),
  );
  const size = sizeOf(made, surroundings);
  return [
    ...(fields.length
      ? [
          {
            ...{ kind: 'no-default' as const, keys: fields.map((field) => `no-default:${field}`) },
            fields: fields.map((field) => ({
              field,
              at: placeOf(draft, blocks, (value) => hasField(value, field)),
            })),
          },
        ]
      : []),
    ...[...websites].flatMap((field) => {
      const forms = surroundings.forms.get(field.replace(/\.value$/, '')) ?? [];
      return forms.length
        ? {
            ...{ kind: 'open-link' as const, field, forms: forms.map(({ name }) => name) },
            // Another form is something new to look at.
            keys: forms.map(({ id }) => `open-link:${field}:${id}`),
            at: placeOf(draft, blocks, (value) => startsWith(value, field)),
          }
        : [];
    }),
    ...(size >= mostForGmail
      ? [{ kind: 'too-large' as const, keys: ['too-large'], size, at: editorOf(draft) }]
      : []),
  ];
}

/** These are always filled in: nobody gets an email without an address, and Vocator makes the links. */
const alwaysThere = ['contact:email', 'contact:vocatorId', viewLink, unsubscribeLink];

/** The merge tags that leave an empty space for some people, also those in links. */
const withoutDefault = (pieces: Pieces): string[] =>
  pieces.flatMap((piece) => {
    if (typeof piece === 'string') {
      return [];
    }
    if ('address' in piece) {
      return withoutDefault(piece.address);
    }
    const field = nowCalled(piece.field);
    return piece.fallback.trim() || alwaysThere.includes(field) ? [] : [field];
  });

const editorOf = ({ mjml }: Content) => (mjml === undefined ? 'blocks' : 'mjml');

/** The first place in the draft with something. For what is in a pattern, that is the pattern. */
function placeOf(draft: Content, blocks: Block[], isThere: (value: unknown) => boolean) {
  const { subject, preview, mjml } = draft;
  if (isThere(subject)) {
    return 'subject';
  }
  if (mjml !== undefined) {
    return 'mjml';
  }
  if (isThere(preview)) {
    return 'preview';
  }
  const found = everyBlock(blocks).find((block) =>
    // The blocks in it have their own turn.
    isThere({ ...block, blocks: undefined, columns: undefined }),
  );
  if (!found) {
    return 'blocks';
  }
  // `expand` makes these ids.
  const pattern = everyBlock(draft.blocks).find(
    ({ type, id }) => type === 'pattern' && found.id.startsWith(`${id.slice(0, 32)}-`),
  );
  return (pattern ?? found).id;
}

/** Whether something in a block is this merge tag without a default text. In a link, it is a text. */
function hasField(value: unknown, wanted: string, key = ''): boolean {
  if (typeof value === 'string') {
    return (
      key !== 'text' &&
      [...value.matchAll(fieldInText)].some(
        ([, field = '', fallback = '']) => nowCalled(field) === wanted && !fallback.trim(),
      )
    );
  }
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { type, field, fallback } = value as Record<string, unknown>;
  if (type === 'field' && typeof field === 'string') {
    return nowCalled(field) === wanted && !String(fallback ?? '').trim();
  }
  return Object.entries(value).some(([key, inside]) => hasField(inside, wanted, key));
}

/** Whether there is a link in it that starts with this merge tag. */
function startsWith(value: unknown, wanted: string, key = ''): boolean {
  if (typeof value === 'string') {
    return key !== 'text' && nowCalled(websiteField(value)?.field ?? '') === wanted;
  }
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.entries(value).some(([key, inside]) => startsWith(inside, wanted, key))
  );
}

/** The published forms that fill in a contact field or have an answer as a merge tag, by that tag. */
export async function readOpenForms(db: Kysely<Database>): Promise<Surroundings['forms']> {
  const forms = await db
    .selectFrom('forms')
    .select(['id', 'name', 'published'])
    .where('published', 'is not', null)
    .where('deletedAt', 'is', null)
    .orderBy((row) => row.fn('lower', ['name']))
    .orderBy('id')
    .execute();
  const tags = forms.flatMap(({ id, name, published }) =>
    questionsIn(published?.blocks ?? []).flatMap((question) => [
      { tag: `entry:${question.name}`, form: { id, name } },
      ...(question.field ? [{ tag: `contact:${question.field}`, form: { id, name } }] : []),
    ]),
  );
  return new Map(
    [...Map.groupBy(tags, ({ tag }) => tag)].map(([tag, all]) => [
      tag,
      all.map(({ form }) => form),
    ]),
  );
}

/** How large the HTML is in bytes when it goes out, with codes as long as the real ones. */
function sizeOf(made: Made, { publicUrl, line, following, sample }: Surroundings) {
  const { draft } = made;
  const code = 'x'.repeat(32);
  const { clicks, opens } = followingOf(draft, following);
  const { html } = needsLine(made) ? withLine(made, line) : made;
  const person = { ...sample, ...dataFields(draft), ...linksFor(publicUrl, code) };
  return Buffer.byteLength(
    fillHtml(
      opens === 'off' ? html : withPixel(html, publicUrl, code),
      person,
      clicks ? followedLink(publicUrl, code, opens === 'totals' ? code : undefined) : undefined,
    ),
  );
}

/** The warnings of plugins. A mistake in a plugin never keeps someone from publishing. */
export async function askPlugins(
  checks: EmailCheck[],
  { id, name, ...made }: Made & { id: string; name: string },
  { line }: Pick<Surroundings, 'line'>,
): Promise<PublishWarning[]> {
  const { kind, draft } = made;
  const { html, plain } = needsLine(made) ? withLine(made, line) : made;
  const write = (pieces: Pieces) =>
    fill(pieces, asTag, undefined, ({ address }) => fill(address, asTag));
  const email: EmailToCheck = {
    ...{ id, name, kind },
    subject: write(draft.subject.map((part) => (part.type === 'text' ? part.text : part))),
    html: fillHtml(html, asTag, ({ address }) => fill(address, asTag)),
    text: write(plain),
  };
  const found = await Promise.all(
    checks.map(async ({ key, plugin, check }): Promise<PublishWarning[]> => {
      try {
        const warning = await within(5_000, check({ ...email }));
        if (!warning) {
          return [];
        }
        const { text, texts, at = editorOf(draft) } = warning;
        return [{ kind: 'plugin', keys: [key], plugin, text, texts, at }];
      } catch (error) {
        console.error(`The warning ${key} of a plugin did not work.`, error);
        return [];
      }
    }),
  );
  return found.flat();
}
