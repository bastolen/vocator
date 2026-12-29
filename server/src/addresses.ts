import { BlockList, isIP } from 'node:net';

import { Router, type RequestHandler } from 'express';
import type { Kysely } from 'kysely';
import { z } from 'zod';

import type { Database } from '@vocator/plugin-kit/server';

import { record, type Kind } from './activity.ts';
import { fail } from './errors.ts';
import { isPage } from './redirects.ts';
import { refusalPage } from './refusal-page.ts';
import { inEnv, readEnv, type Env, type Setting } from './settings.ts';
import {
  addressHeader,
  addressInHeader,
  addressOfVisitor,
  connectionOf,
  normalAddress,
} from './visitor.ts';

/** One address or range that may open Vocator, such as `192.0.2.0/24`. */
interface Allowed {
  address: string;
  name: string;
}

interface Settings {
  /** Whether only the addresses on the list may open what is under /auth. */
  on: boolean;
  /** Where the visitor's address is: the name of a header, or `connection`. */
  source: string;
  allowed: Allowed[];
}

const Source = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9-]+$/, 'has to be the name of a header, or connection.')
  .max(100, 'is too long.');
const Change = z.object({
  version: z.int(),
  on: z.boolean(),
  source: Source,
  allowed: z
    .array(
      z.object({
        address: z.string().trim().max(100),
        name: z.string().trim().max(100).default(''),
      }),
    )
    .max(200),
});

/** The same settings in .env, where each of them can be without the others. */
const envSettings = {
  on: {
    env: 'IP_LIST',
    rule: z.enum(['on', 'off'], 'has to be on or off.').transform((text) => text === 'on'),
  },
  source: {
    env: 'IP_ADDRESS_HEADER',
    rule: Source,
  },
  allowed: {
    env: 'IP_LIST_ADDRESSES',
    rule: z.string().transform((text, context): Allowed[] => {
      try {
        const typed = text.split(',').map((one) => one.trim());
        return tidy(typed.filter(Boolean).map((address) => ({ address, name: '' })));
      } catch {
        context.addIssue({
          code: 'custom',
          message: 'has to be IP addresses or ranges with a comma between them, each of them once.',
        });
        return z.NEVER;
      }
    }),
  },
} satisfies Record<keyof Settings, Setting>;

/** Throws when something in .env is not right, so Vocator says so when it starts. */
export function readAddressesEnv(env: Env): Partial<Settings> {
  const { on, source, allowed } = envSettings;
  return { ...readEnv({ on }, env), ...readEnv({ source }, env), ...readEnv({ allowed }, env) };
}

/** For so long a copy of Vocator does not look whether another one, or the command, changed the list. */
const keepFor = 2000;

export type Addresses = ReturnType<typeof createAddresses>;

/** Finds the address of each visitor, and keeps out who is not on the list. */
export function createAddresses(db: Kysely<Database>, env: Env) {
  const fromEnv = readAddressesEnv(env);
  let latest: { at: number; settings: ReturnType<typeof readForVisitors> } | undefined;

  async function readForVisitors() {
    const { on, source, allowed } = { ...(await readSettings(db)), ...fromEnv };
    return { on, source, covers: makeList(allowed) };
  }

  function find() {
    if (!latest || performance.now() - latest.at > keepFor) {
      const mine = { at: performance.now(), settings: readForVisitors() };
      latest = mine;
      // Without the database nobody gets in, and the next visitor tries again.
      mine.settings.catch(() => {
        if (latest === mine) {
          latest = undefined;
        }
      });
    }
    return latest.settings;
  }

  /** Puts the address on `request.ip`, so everything that uses one uses the same. */
  const findVisitor: RequestHandler = async (request, response, next) => {
    const { on, source, covers } = await find();
    const address = addressOfVisitor(request, source);
    Object.defineProperty(request, 'ip', { value: address, configurable: true });
    delete request.headers[addressHeader];
    if (address) {
      request.headers[addressHeader] = address;
    }
    response.locals.mayOpen = !on || covers(address);
    next();
  };

  /**
   * Refuses who is not on the list. This is not in the activity log, because anyone could fill it up
   * that way: one person with IPv6 already has more addresses than fit in there.
   */
  const keepOut: RequestHandler = (request, response, next) => {
    if (response.locals.mayOpen) {
      return next();
    }
    response.set('Cache-Control', 'no-store');
    if (isPage(request)) {
      return void response.status(403).send(refusalPage(request));
    }
    const text = `Only some IP addresses may open this Vocator, and ${request.ip} is not one of them. Ask an administrator to add it.`;
    throw fail(403, text, 'address-refused');
  };

  return { fromEnv, findVisitor, keepOut, forget: () => void (latest = undefined) };
}

/** The routes for the list, at `/auth/api/addresses`. Only for administrators. */
export function addressesRouter(db: Kysely<Database>, addresses: Addresses) {
  const router = Router();
  const { fromEnv } = addresses;

  router.get('/', async (request, response) => {
    const { version, on, source, allowed } = { ...(await readSettings(db)), ...fromEnv };
    const address = addressOfVisitor(request, source);
    response.json({
      version,
      on,
      source,
      allowed: allowed.map((one) => ({ ...one, wide: isWide(one.address) })),
      address,
      listed: makeList(allowed)(address),
      connection: connectionOf(request),
      inEnv: {
        on: fromEnv.on !== undefined,
        source: fromEnv.source !== undefined,
        allowed: fromEnv.allowed !== undefined,
      },
    });
  });

  // What a header would give for this request, before someone chooses it.
  router.get('/seen/:source', (request, response) => {
    const source = Source.parse(request.params.source);
    response.json({ address: addressInHeader(request, source) ?? null });
  });

  // Everything at once, because whether you keep yourself out depends on all of it together.
  router.put('/', async (request, response) => {
    const { version, ...change } = Change.parse(request.body);
    const after = { ...change, allowed: tidy(change.allowed) };
    await db.transaction().execute(async (transaction) => {
      const saved = await readSettings(transaction, true);
      const before = { ...saved, ...fromEnv };
      if (before.version !== version) {
        throw fail(409, 'Someone else changed this in the meantime.', 'changed-meanwhile');
      }
      const isOther = (key: keyof Settings) =>
        key in fromEnv && JSON.stringify(after[key]) !== JSON.stringify(before[key]);
      if (isOther('on') || isOther('source') || isOther('allowed')) {
        throw inEnv();
      }
      const address = addressOfVisitor(request, after.source);
      if (after.on && !makeList(after.allowed)(address)) {
        const text = `Vocator would see your address as ${address}, and that is not on the list.`;
        // Then it can be the address of the web server, which does not belong on the list.
        const other = after.source !== before.source;
        throw fail(409, text, other ? 'own-address-source' : 'own-address');
      }
      // What is in .env does not take the place of what someone saved, which counts again later.
      const { on, source, allowed } = saved;
      const kept = Object.fromEntries(
        Object.entries({ on, source, allowed }).filter(([key]) => key in fromEnv),
      );
      await transaction
        .updateTable('settings')
        .set({ value: { ...after, ...kept }, version: version + 1 })
        .where('name', '=', 'addresses')
        .execute();
      for (const [kind, details] of differences(before, after)) {
        await record(transaction, { kind, userId: request.user.id, details, address: request.ip });
      }
    });
    addresses.forget();
    response.json({ version: version + 1 });
  });

  return router;
}

/** Lets every address open Vocator again. Says whether the list was on. */
export async function switchOff(db: Kysely<Database>) {
  return db.transaction().execute(async (transaction) => {
    const { version, ...before } = await readSettings(transaction, true);
    if (!before.on) {
      return false;
    }
    await transaction
      .updateTable('settings')
      .set({ value: { ...before, on: false }, version: version + 1 })
      .where('name', '=', 'addresses')
      .execute();
    await record(transaction, { kind: 'access.off' });
    return true;
  });
}

/** `lock` makes someone else who changes it wait until this transaction is done. */
async function readSettings(db: Kysely<Database>, lock = false) {
  const { value, version } = await db
    .selectFrom('settings')
    .select(['value', 'version'])
    .where('name', '=', 'addresses')
    .$if(lock, (query) => query.forUpdate())
    .executeTakeFirstOrThrow();
  return { ...(value as Settings), version };
}

/** What to write in the activity log about a change. */
function differences(before: Settings, after: Settings) {
  const found: [Kind, Record<string, unknown>][] = [];
  const describe = ({ address, name }: Allowed) => (name ? `${address} (${name})` : address);
  const old = before.allowed.map(describe);
  const now = after.allowed.map(describe);
  const added = now.filter((one) => !old.includes(one)).join(', ');
  const removed = old.filter((one) => !now.includes(one)).join(', ');
  if (added || removed) {
    found.push(['access.list', { ...(added && { added }), ...(removed && { removed }) }]);
  }
  if (before.source !== after.source) {
    found.push(['access.source', { source: [before.source, after.source] }]);
  }
  if (before.on !== after.on) {
    found.push([after.on ? 'access.on' : 'access.off', {}]);
  }
  return found;
}

/** Checks each address, writes it in one way, and refuses the same one twice. */
function tidy(allowed: Allowed[]) {
  const list = allowed.map(({ address, name }) => ({ address: normalRange(address), name }));
  if (new Set(list.map(({ address }) => address)).size < list.length) {
    throw fail(409, 'This address is already on the list.', 'address-twice');
  }
  return list;
}

/** One way to write an address or a range. Throws when it is not one. */
export function normalRange(text: string) {
  const [typed = '', size, ...more] = text.split('/');
  const address = normalAddress(typed);
  const bits = isIP(address ?? '') === 6 ? 128 : 32;
  // A range of IPv4 inside IPv6 counts the 96 bits before it too.
  const before = isIP(typed) === 6 && bits === 32 ? 96 : 0;
  const fixed = size === undefined ? bits : Number(size) - before;
  const isSize = size === undefined || /^\d{1,3}$/.test(size);
  if (!address || more.length || !isSize || fixed < 0 || fixed > bits) {
    throw fail(400, 'This is not an IP address or a range of them.', 'bad-address');
  }
  if (toBits(address).slice(fixed).includes('1')) {
    throw fail(400, 'A range has to begin with its first address.', 'range-start');
  }
  return fixed === bits ? address : `${address}/${fixed}`;
}

function toBits(address: string) {
  const write = (parts: string[], base: number, length: number) =>
    parts.map((part) => parseInt(part, base).toString(2).padStart(length, '0')).join('');
  if (isIP(address) === 4) {
    return write(address.split('.'), 10, 8);
  }
  // The :: stands for as many zeros as are missing.
  const [start = [], end = []] = address.split('::').map((part) => (part ? part.split(':') : []));
  const zeros = Array<string>(8 - start.length - end.length).fill('0');
  return write([...start, ...zeros, ...end], 16, 16);
}

/** Whether a range is larger than any network, so it lets about everyone in. */
function isWide(range: string) {
  const [address = '', size] = range.split('/');
  return size !== undefined && Number(size) < (isIP(address) === 6 ? 16 : 8);
}

/** Whether an address is in one of these ranges. */
export const rangesCover = (ranges: string[], address: string | undefined) =>
  makeList(ranges.map((address) => ({ address, name: '' })))(address);

/** Makes a quick check for whether an address is on the list. */
function makeList(allowed: Allowed[]) {
  // Apart, because in one list a range of IPv6 such as ::/64 would let in all of IPv4.
  const lists = { ipv4: new BlockList(), ipv6: new BlockList() };
  const familyOf = (address: string) => (isIP(address) === 6 ? 'ipv6' : 'ipv4');
  for (const { address: range } of allowed) {
    const [address = '', size] = range.split('/');
    const family = familyOf(address);
    if (size === undefined) {
      lists[family].addAddress(address, family);
    } else {
      lists[family].addSubnet(address, Number(size), family);
    }
  }
  return (address: string | undefined) =>
    address !== undefined && lists[familyOf(address)].check(address, familyOf(address));
}
