import { Router } from 'express';
import type { Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, PluginContext } from '@vocator/plugin-kit/server';

import { record, type Kind } from './activity.ts';
import { AllowedHosts, type openAllowedHosts } from './allowed-hosts.ts';
import { Country, type openCountry } from './default-country.ts';
import { FormWebsites, type openFormWebsites } from './form-websites.ts';
import { countries } from './fuzzy.ts';
import { notAllowed } from './permissions.ts';
import { inEnv } from './settings.ts';
import { ShowDot, type openShowDot } from './show-dot.ts';
import { TimeZone, type openTimeZone } from './time-zone.ts';
import type { openUnsubscribeLine } from './unsubscribe-line.ts';
import { LineText } from './unsubscribe-text.ts';

/** What someone chose, and the version of the setting that they saw. */
const changed = (value: z.ZodType<string, string>) =>
  z.object({ value, version: z.int() }).optional();
/** Saved as the names alone, so what someone pasted around them is gone. */
const Websites = FormWebsites.transform((websites) => websites.join(', '));
const Hosts = AllowedHosts.transform((hosts) => hosts.join(', '));
const Change = z.object({
  timeZone: changed(TimeZone),
  country: changed(Country),
  formWebsites: changed(Websites),
  allowedHosts: changed(Hosts),
  unsubscribeLine: changed(LineText),
  showDot: changed(ShowDot),
});

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  timeZone: ReturnType<typeof openTimeZone>;
  country: ReturnType<typeof openCountry>;
  formWebsites: ReturnType<typeof openFormWebsites>;
  allowedHosts: ReturnType<typeof openAllowedHosts>;
  unsubscribeLine: ReturnType<typeof openUnsubscribeLine>;
  showDot: ReturnType<typeof openShowDot>;
  /** Looks for duplicates right away, when that is little work. */
  checkFew: () => Promise<void>;
}

/** The routes for the general settings, at `/auth/api/general`. */
export function generalRouter(options: Options) {
  const { db, allow, timeZone, country, formWebsites, allowedHosts } = options;
  const { unsubscribeLine, showDot, checkFew } = options;
  const router = Router();

  /** One of them can be in .env, and the other one not. */
  const read = async (
    group:
      | typeof timeZone
      | typeof country
      | typeof formWebsites
      | typeof allowedHosts
      | typeof unsubscribeLine
      | typeof showDot,
  ) => ({
    value: String((await group.current()) ?? ''),
    version: (await group.saved()).version,
    inEnv: Boolean(group.env),
  });

  router.get('/', allow('general.view'), async (_request, response) => {
    response.json({
      timeZone: await read(timeZone),
      country: await read(country),
      formWebsites: await read(formWebsites),
      allowedHosts: await read(allowedHosts),
      unsubscribeLine: await read(unsubscribeLine),
      showDot: await read(showDot),
      countries,
    });
  });

  router.put('/', allow('general.edit'), async (request, response) => {
    const change = Change.parse(request.body);
    const { timeZone: zone, country: land, formWebsites: websites, allowedHosts: hosts } = change;
    const { unsubscribeLine: line, showDot: dot } = change;
    if (zone && timeZone.env) {
      throw inEnv();
    }
    if (land && country.env) {
      throw inEnv();
    }
    if (websites && formWebsites.env) {
      throw inEnv();
    }
    // It decides where data can go, so a role is not enough.
    if (hosts && !request.user.admin) {
      throw notAllowed();
    }
    if (hosts && allowedHosts.env) {
      throw inEnv();
    }
    if (line && unsubscribeLine.env) {
      throw inEnv();
    }
    if (dot && showDot.env) {
      throw inEnv();
    }
    const before = {
      zone: await timeZone.current(),
      land: (await country.current()) ?? '',
      websites: (await formWebsites.current()).join(', '),
      hosts: (await allowedHosts.current()).join(', '),
      line: await unsubscribeLine.current(),
      dot: String(await showDot.current()),
    };
    await db.transaction().execute(async (transaction) => {
      const write = async (kind: Kind, from: string, to: string) => {
        if (from === to) {
          return;
        }
        const entry = { kind, userId: request.user.id, address: request.ip };
        // Of something that is on or off, the kind already says it.
        const details = kind.startsWith('general.dot-') ? {} : { from, to };
        await record(transaction, { ...entry, details });
      };
      if (zone) {
        await timeZone.save(transaction, { timeZone: zone.value }, zone.version);
        await write('general.time-zone', before.zone, zone.value);
      }
      if (land) {
        await country.save(transaction, { country: land.value }, land.version);
        await write('general.country', before.land, land.value);
      }
      if (websites) {
        await formWebsites.save(transaction, { websites: websites.value }, websites.version);
        await write('general.form-websites', before.websites, websites.value);
      }
      if (hosts) {
        await allowedHosts.save(transaction, { hosts: hosts.value }, hosts.version);
        await write('general.allowed-hosts', before.hosts, hosts.value);
      }
      if (line) {
        await unsubscribeLine.save(transaction, { text: line.value }, line.version);
        await write('general.unsubscribe-line', before.line, line.value);
      }
      if (dot) {
        await showDot.save(transaction, { showDot: dot.value }, dot.version);
        const kind = dot.value === 'true' ? 'general.dot-on' : 'general.dot-off';
        await write(kind, before.dot, dot.value);
      }
    });
    if (land) {
      await checkFew();
    }
    response.json({});
  });

  return router;
}
