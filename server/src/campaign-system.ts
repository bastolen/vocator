import type { Kysely } from 'kysely';

import type { CampaignStepProblem, Database, User } from '@vocator/plugin-kit/server';

import { say } from './campaign-changes.ts';
import type { SystemSettings } from './campaign-content.ts';
import { CannotGoOn, valuesOf, type Context } from './campaign-runs.ts';
import { findSecret } from './campaign-secrets.ts';
import { readFields } from './contact-fields.ts';
import { hidden, hideSensitive, readPerson } from './merge-values.ts';
import { OutgoingError, readAddress, type CallSystem } from './outgoing.ts';
import type { Maker } from './plugin-blocks.ts';
import { withContext } from './run-values.ts';
import type { Vault } from './secrets.ts';

/** The step "Tell a system": it sends a request to another system, with what someone filled in. */

type Text = SystemSettings['content'];
/** What a merge tag stands for. A number stays a number, for JSON. */
type Value = string | number | boolean;
type Values = Record<string, Value>;

/** Vocator writes these itself, or they are about the connection. */
const ownHeaders =
  /^(host|content-length|transfer-encoding|connection|keep-alive|upgrade|te|trailer|expect|idempotency-key|proxy-.*)$/i;
const headerName = /^[\w!#$%&'*+.^`|~-]+$/;

const valueOf = (part: Extract<Text[number], { type: 'field' }>, values: Values) =>
  values[part.field] ?? (part.fallback || undefined);

const write = (text: Text, values: Values, change = (value: string) => value) =>
  text
    .map((part) => (part.type === 'text' ? part.text : change(String(valueOf(part, values) ?? ''))))
    .join('');

/** A value in the address never changes where the request goes, only what comes after the name. */
export const writeAddress = (address: Text, values: Values) =>
  write(address, values, (value) => {
    if (/^\.+$/.test(value)) {
      throw new CannotGoOn('system:address');
    }
    return encodeURIComponent(value.toWellFormed());
  }).trim();

/** A header is one line, in the only letters that it can have. */
const writeHeader = (value: Text, values: Values) =>
  Buffer.from(
    write(value, values)
      // eslint-disable-next-line no-control-regex -- These characters are what it takes out.
      .replace(/[\0-\x1f\x7f]+/g, ' ')
      .trim(),
  ).toString('latin1');

/**
 * Fills in JSON. Between quotes, a value becomes a part of that text. Everywhere else it is a value of its
 * own: a number, true, a text with quotes, or null when there is nothing.
 */
export function writeJson(content: Text, values: Values) {
  let isQuoted = false;
  return content
    .map((part) => {
      if (part.type === 'text') {
        for (const [found] of part.text.matchAll(/\\.|"/gs)) {
          if (found === '"') {
            isQuoted = !isQuoted;
          }
        }
        return part.text;
      }
      const value = valueOf(part, values);
      return isQuoted
        ? JSON.stringify(String(value ?? '')).slice(1, -1)
        : JSON.stringify(value ?? null);
    })
    .join('');
}

const isJson = (text: string) => {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
};

const isEmpty = (text: Text) => !text.some((part) => part.type === 'field' || part.text.trim());
const hasContent = ({ method, content }: SystemSettings) => method !== 'GET' && !isEmpty(content);

/** The name of the system has to be there without merge tags, so nobody else decides where data goes. */
const isFixed = ([first, ...rest]: Text) =>
  !rest.length || (first?.type === 'text' && /^\s*https?:\/\/[^/?#\\]+[/?#]/i.test(first.text));

/** Everything that it uses of a contact and of what started the run. */
export const tagsOfSystem = ({ address, headers, content }: SystemSettings) => [
  ...new Set(
    [address, content, ...headers.map(({ value }) => value)].flatMap((text) =>
      text.flatMap((part) => (part.type === 'field' ? [part.field] : [])),
    ),
  ),
];

/** What is wrong with the address, the headers and the content, before the campaign can go live. */
export async function systemProblems(
  settings: SystemSettings,
  db: Kysely<Database>,
  hosts: string[],
): Promise<CampaignStepProblem[]> {
  const { address, headers, format, content } = settings;
  const problems: CampaignStepProblem[] = [];
  if (isEmpty(address)) {
    return [say('Fill in the address of the system.', 'Vul het adres van het systeem in.')];
  }
  if (!isFixed(address)) {
    problems.push(
      say(
        'The address has to start with https:// and the name of the system. What you fill in can only come after that.',
        'Het adres moet beginnen met https:// en de naam van het systeem. Wat je invult, kan alleen daarna komen.',
      ),
    );
  } else {
    try {
      readAddress(writeAddress(address, {}), hosts);
    } catch (error) {
      problems.push(
        error instanceof OutgoingError && error.problem === 'host'
          ? say(
              'This host is not in the list of allowed hosts. An administrator can add it under Settings, General.',
              'Deze host staat niet in de lijst met toegestane hosts. Een beheerder kan die toevoegen onder Instellingen, Algemeen.',
            )
          : say(
              'Fill in a web address that starts with https://, without a name and password in it.',
              'Vul een webadres in dat begint met https://, zonder naam en wachtwoord erin.',
            ),
      );
    }
  }
  const names = new Set<string>();
  for (const { name, value, secret } of headers) {
    const shown = `\u2068${name}\u2069`;
    if (!name.trim()) {
      problems.push(say('Give every header a name.', 'Geef elke header een naam.'));
    } else if (!headerName.test(name.trim())) {
      problems.push(
        say(
          `${shown} cannot be the name of a header.`,
          `${shown} kan niet de naam van een header zijn.`,
        ),
      );
    } else if (ownHeaders.test(name.trim())) {
      problems.push(
        say(
          `Vocator fills in the header ${shown} itself.`,
          `Vocator vult de header ${shown} zelf in.`,
        ),
      );
    } else if (names.has(name.trim().toLowerCase())) {
      problems.push(
        say(`The header ${shown} is there twice.`, `De header ${shown} staat er twee keer in.`),
      );
    } else if (secret && !(await findSecret(db, secret, address))) {
      problems.push(
        say(
          `Fill in the secret value of ${shown} again, because it was for another address.`,
          `Vul de geheime waarde van ${shown} opnieuw in, want die was voor een ander adres.`,
        ),
      );
    } else if (!secret && isEmpty(value)) {
      problems.push(say(`Fill in the header ${shown}.`, `Vul de header ${shown} in.`));
    }
    names.add(name.trim().toLowerCase());
  }
  if (hasContent(settings) && format === 'json' && !isJson(writeJson(content, {}))) {
    problems.push(say('The content is not valid JSON.', 'De inhoud is geen geldige JSON.'));
  }
  return problems;
}

interface Tools {
  maker: Maker;
  timeZone: () => Promise<string>;
}

/**
 * What the merge tags stand for. Another system wants a number or a date as it is, so not in the language
 * of the contact.
 */
async function readValues(
  db: Kysely<Database>,
  contactId: string,
  used: string[],
  context: Context,
  { maker, timeZone }: Tools,
  /** Only for a test: nobody sees more there than they may. */
  viewer?: Pick<User, 'may'>,
): Promise<Values> {
  const values = withContext(maker.plugins.values, async () => context, timeZone);
  const person = await readPerson(db, contactId, used, { values, timeZone });
  const shown = viewer
    ? await hideSensitive(db, person, used, viewer, context.entry?.fields)
    : person;
  const types = new Map<string, string>();
  const plain = new Map<string, unknown>(Object.entries(valuesOf(context)));
  for (const [name, { type }] of Object.entries(context.entry?.types ?? {})) {
    if (type) {
      types.set(`entry:${name}`, type);
    }
  }
  const source = context.given?.start === 'event' ? 'event' : 'start';
  for (const [name, type] of Object.entries(context.given?.types ?? {})) {
    types.set(`${source}:${name}`, type);
  }
  types.set('segment:joined', 'date-time');
  if (contactId && used.some((id) => id.startsWith('contact:'))) {
    const { fields } = await db
      .selectFrom('contacts')
      .select('fields')
      .where('id', '=', contactId)
      .executeTakeFirstOrThrow();
    for (const { name, type } of await readFields(db)) {
      types.set(`contact:${name}`, type);
      plain.set(`contact:${name}`, fields[name]);
    }
  }
  return Object.fromEntries(
    used.flatMap((id): [string, Value][] => {
      if (shown[id] === hidden) {
        return [[id, hidden]];
      }
      const value = plain.get(id);
      if (typeof value === 'number' || typeof value === 'boolean') {
        return [[id, value]];
      }
      if (typeof value === 'string' && value && types.get(id)?.startsWith('date')) {
        return [[id, value]];
      }
      const words = shown[id];
      return words === undefined ? [] : [[id, words]];
    }),
  );
}

/** The request without the headers, which can have a key in them. */
export async function writeRequest(
  db: Kysely<Database>,
  contactId: string,
  settings: SystemSettings,
  context: Context,
  tools: Tools,
  viewer?: Pick<User, 'may'>,
) {
  const { method, address, headers, format, content } = settings;
  const values = await readValues(db, contactId, tagsOfSystem(settings), context, tools, viewer);
  return {
    method,
    address: writeAddress(address, values),
    headers: headers.flatMap(({ name, value, secret }) =>
      secret ? [] : [[name.trim(), writeHeader(value, values)] as const],
    ),
    ...(hasContent(settings) && {
      content: format === 'json' ? writeJson(content, values) : write(content, values),
    }),
  };
}

/** After this many problems in a row, a system gets a minute of rest, so other steps do not wait for it. */
const enough = 3;
const rest = 60_000;

export function createSystemStep(tools: Tools & { vault: Vault; callSystem: CallSystem }) {
  const tired = new Map<string, { problems: number; until: number }>();

  /** Sends the request, unless test mode stops that. The kind of error says whether a later try can still work. */
  return async function tell(
    settings: SystemSettings,
    {
      db,
      contactId,
      context,
      key,
    }: { db: Kysely<Database>; contactId: string; context: Context; key: string },
  ) {
    if (!isFixed(settings.address)) {
      throw new CannotGoOn('system:address');
    }
    const { method, address, headers, content } = await writeRequest(
      db,
      contactId,
      settings,
      context,
      tools,
    );
    const secrets = await Promise.all(
      settings.headers.flatMap(({ name, secret }) =>
        secret ? [readSecret(db, settings, name, secret)] : [],
      ),
    );
    const own = Object.fromEntries([...headers, ...secrets]);
    const hasType = Object.keys(own).some((name) => name.toLowerCase() === 'content-type');
    const type = settings.format === 'json' ? 'application/json' : 'text/plain; charset=utf-8';
    const { host } = URL.canParse(address) ? new URL(address) : { host: '' };
    const last = tired.get(host);
    if (last && last.problems >= enough && last.until > Date.now()) {
      throw new Error('system:offline');
    }
    const failed = (problem: string) => {
      tired.set(host, { problems: (last?.problems ?? 0) + 1, until: Date.now() + rest });
      return new Error(problem);
    };
    let status: number;
    try {
      ({ status } = await tools.callSystem({
        ...{ address, method, content },
        headers: {
          ...(content !== undefined && !hasType && { 'content-type': type }),
          ...own,
          // The same for every try of this step, so the other system can see that it had it before.
          'idempotency-key': key,
        },
      }));
    } catch (error) {
      if (!(error instanceof OutgoingError)) {
        throw error;
      }
      if (error.problem === 'test-mode') {
        return 'test-mode' as const;
      }
      if (error.problem !== 'offline') {
        throw new CannotGoOn(`system:${error.problem}`);
      }
      throw failed('system:offline');
    }
    if (status >= 200 && status < 300) {
      tired.delete(host);
      return 'sent' as const;
    }
    // The other system is busy or has a problem itself, so a later try can work.
    if (status >= 500) {
      throw failed(`system:status:${status}`);
    }
    tired.delete(host);
    if ([408, 425, 429].includes(status)) {
      throw new Error(`system:status:${status}`);
    }
    throw new CannotGoOn(`system:status:${status}`);
  };

  async function readSecret(
    db: Kysely<Database>,
    { address }: SystemSettings,
    name: string,
    id: string,
  ): Promise<readonly [string, string]> {
    const secret = await findSecret(db, id, address);
    const value = secret && (await tools.vault.decrypt(secret).catch(() => undefined));
    if (!value) {
      throw new CannotGoOn('system:secret');
    }
    return [name.trim(), value];
  }
}
