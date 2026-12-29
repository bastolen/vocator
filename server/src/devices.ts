import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';

import type { Request } from 'express';
import type { Generated, Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { readSecrets } from './secrets.ts';
import { sure } from './sure.ts';

/** With what someone visits a website or opens an email, only for people whom Vocator follows. */

export type DeviceKind = 'computer' | 'phone' | 'tablet';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    contactDevices: {
      id: Generated<string>;
      contactId: string;
      at: Generated<Date>;
      kind: DeviceKind;
      browser: string | null;
      system: string | null;
      userAgent: string;
      languages: string;
      shortAddress: string | null;
      addressHash: Buffer | null;
    };
  }
}

/** The first that fits counts, because most browsers also have the names of others in it. */
const browsers: [string, RegExp][] = [
  ['Edge', /\bEdg(e|A|iOS)?\//],
  ['Opera', /\b(OPR|Opera|OPT)\//],
  ['Samsung Internet', /\bSamsungBrowser\//],
  ['Vivaldi', /\bVivaldi\//],
  ['DuckDuckGo', /\b(DuckDuckGo|Ddg)\//],
  ['Thunderbird', /\bThunderbird\//],
  ['Outlook', /\b(Outlook|MSOffice)\b/],
  ['Firefox', /\b(Firefox|FxiOS)\//],
  ['Chrome', /\b(Chrome|CriOS|Chromium)\//],
  ['Safari', /\bVersion\/[\d.]+.*\bSafari\//],
];
const systems: [string, RegExp][] = [
  ['iPadOS', /\biPad\b/],
  ['iOS', /\b(iPhone|iPod)\b/],
  ['Android', /\bAndroid\b/],
  ['Windows', /\bWindows\b/],
  ['ChromeOS', /\bCrOS\b/],
  ['macOS', /\bMacintosh\b|\bMac OS X\b/],
  ['Linux', /\bLinux\b|\bX11\b/],
];
const nameIn = (names: [string, RegExp][], text: string) =>
  names.find(([, pattern]) => pattern.test(text))?.[0] ?? null;

/** Mail services that get the pictures of an email themselves. Then nobody knows the device. */
const proxies = /GoogleImageProxy|YahooMailProxy|^Mozilla\/5\.0$/;

/** What the `User-Agent` header says. An iPad says that it is a Mac, but no Mac has a touch screen. */
export function readDevice(userAgent: string, hasTouch = false) {
  const isPad = hasTouch && /\bMacintosh\b/.test(userAgent);
  const isTablet =
    isPad ||
    /\biPad\b|\bTablet\b|\bKindle\b|\bSilk\//.test(userAgent) ||
    (/\bAndroid\b/.test(userAgent) && !/\bMobile\b/.test(userAgent));
  const isPhone = /\biPhone\b|\biPod\b|\bMobile\b/.test(userAgent);
  const kind: DeviceKind = isTablet ? 'tablet' : isPhone ? 'phone' : 'computer';
  return {
    kind,
    browser: nameIn(browsers, userAgent),
    system: isPad ? 'iPadOS' : nameIn(systems, userAgent),
  };
}

/** Without the last part: of IPv6 the first 48 bits stay. A country can still be found with it. */
export function shorten(address = '') {
  const old = address.replace(/^::ffff:(?=\d+\.)/i, '');
  if (isIP(old) === 4) {
    return old.replace(/\d+$/, '0');
  }
  if (isIP(address) !== 6) {
    return null;
  }
  // Node writes every address in the same way, with all zeros that it can leave out.
  const { hostname } = new URL(`http://[${address.replace(/%.*$/, '')}]`);
  const [start = '', end] = hostname.slice(1, -1).split('::');
  const parts = start.split(':').filter(Boolean);
  const after = end?.split(':').filter(Boolean) ?? [];
  const zeros = Array<string>(8 - parts.length - after.length).fill('0');
  const first = [...parts, ...zeros, ...after].slice(0, 3).join(':');
  return new URL(`http://[${first}::]`).hostname.slice(1, -1);
}

export type Devices = ReturnType<typeof openDevices>;

export function openDevices(secret: string) {
  const key = createHmac('sha256', sure(readSecrets(secret)[0]).value)
    .update('vocator address')
    .digest();
  return {
    /** Saves the device of this request, and gives its id. Nothing when nobody knows the device. */
    async save(db: Kysely<Database>, contactId: string, request: Request, hasTouch = false) {
      const userAgent = (request.get('User-Agent') ?? '').slice(0, 500).toWellFormed();
      if (!userAgent || proxies.test(userAgent)) {
        return;
      }
      const { id } = await db
        .insertInto('contactDevices')
        .values({
          ...{ contactId, userAgent, ...readDevice(userAgent, hasTouch) },
          languages: (request.get('Accept-Language') ?? '').slice(0, 200).toWellFormed(),
          shortAddress: shorten(request.ip),
          addressHash: request.ip ? createHmac('sha256', key).update(request.ip).digest() : null,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      return id;
    },
  };
}
