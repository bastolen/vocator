import { domainToASCII } from 'node:url';

import { z } from 'zod';

import type {
  MailProvider,
  MailSetting,
  ProviderProblem,
  Unchecked,
} from '@vocator/plugin-kit/server';

import { fail } from './errors.ts';
import type { MailService } from './mail.ts';
import type { Setting } from './settings.ts';
import { sure } from './sure.ts';

/** Something that a provider said no to, with the reason that people see. */
export const problem = (problem: ProviderProblem | 'taken', message: string) =>
  Object.assign(new Error(message), { problem });

/** `refused` is for everything else. */
const known = ['offline', 'key', 'access', 'sender', 'recipient', 'limit'] as const;

/** Makes a way to send email of a provider with a few settings, such as a key and its secret. */
export function providerService(id: string, provider: MailProvider<Unchecked>): MailService {
  const { title, titles, description, descriptions } = provider;
  const own = Object.entries(provider.settings as Record<string, MailSetting>);
  const settings = Object.fromEntries(
    own.map(([key, { env, secret, pattern = /^\P{Cc}+$/u }]): [string, Setting<string>] => [
      key,
      { env, secret, rule: z.string().max(1000, 'is too long.').regex(pattern, 'is not right.') },
    ]),
  );
  const open = own.filter(([, { secret }]) => !secret).map(([key]) => key);
  const Typed = z.record(z.string(), z.string().trim());

  return {
    ...{ id, title, titles, description, descriptions, settings },
    fields: own.map(([key, { title, titles, hint, hints, secret }]) => ({
      ...{ key, title, titles, hint, hints, secret },
    })),

    describe: (values) => Object.fromEntries(open.map((key) => [key, values[key]])),

    complete(input, saved) {
      const typed = Typed.parse(input);
      // A secret goes to the same place as before, or someone types it again.
      const same = saved && open.every((key) => saved[key] === typed[key]);
      return Object.fromEntries(
        Object.entries(settings).map(([key, { secret, rule }]) => {
          if (secret && !typed[key]) {
            if (same) {
              return [key, String(saved[key])];
            }
            throw fail(400, `${key} is missing.`, `secret-needed:${key}`);
          }
          if (!rule.safeParse(typed[key]).success) {
            throw fail(400, `${key} is not right.`, `check-setting:${key}`);
          }
          return [key, sure(typed[key])];
        }),
      );
    },

    send: (values, { attachments, ...mail }) =>
      provider.send(values as Record<string, string>, {
        ...mail,
        attachments: attachments.map(({ filename, path, cid }) => {
          const [, contentType = '', base64 = ''] = path.match(/^data:([^;]+);base64,(.*)$/) ?? [];
          return { filename, contentType, base64, cid };
        }),
      }),

    reports: provider.reports as MailService['reports'],
    checkDomain: provider.checkDomain as MailService['checkDomain'],

    isForNow(error) {
      return ['offline', 'limit'].includes(this.problemOf(error));
    },

    problemOf(error) {
      const { problem } = (error ?? {}) as { problem?: ProviderProblem };
      return known.find((one) => one === problem) ?? 'refused';
    },
  };
}

/** The same for one of a plugin, which can only use names in .env that are clearly its own. */
export function pluginProvider(id: string, provider: MailProvider) {
  const start = `${id.replaceAll('-', '_').toUpperCase()}_`;
  for (const { env } of Object.values(provider.settings)) {
    if (!env.startsWith(start) || !/^[A-Z\d_]+$/.test(env)) {
      throw new Error(`The name "${env}" in .env has to start with ${start}`);
    }
  }
  return providerService(`plugin.${id}`, provider);
}

/** Writes a domain such as bücher.example in ASCII, which providers ask for. */
export function ascii(address: string) {
  const at = address.lastIndexOf('@') + 1;
  return address.slice(0, at) + (domainToASCII(address.slice(at)) || address.slice(at));
}

/** Sends JSON to the API of a provider, and gives back what it says. */
export const post = (url: string, headers: Record<string, string>, body: string) =>
  call('POST', url, headers, body);

/** The same for any kind of request. */
export async function call(
  method: 'GET' | 'POST' | 'PUT',
  url: string,
  headers: Record<string, string>,
  body?: string,
) {
  try {
    const response = await fetch(url, {
      ...{ method, headers, body },
      // Nobody sends these emails on to another address.
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    });
    const text = await response.text();
    return { status: response.status, headers: response.headers, answer: readJson(text) };
  } catch (error) {
    const { name, cause } = error as Error & { cause?: { code?: string } };
    throw Object.assign(
      problem('offline', `${new URL(url).host} cannot be reached: ${cause?.code ?? name}.`),
      { maybeSent: !notConnected.test(cause?.code ?? '') },
    );
  }
}

/** What goes wrong before the provider got anything. After the rest, nobody knows if it did. */
const notConnected =
  /^(ECONNREFUSED|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|UND_ERR_CONNECT_TIMEOUT|ERR_TLS_\w+|CERT_\w+|\w+_CERT\w*|UNABLE_TO_\w+)$/;

function readJson(text: string): Unchecked {
  try {
    return JSON.parse(text) ?? {};
  } catch {
    return {};
  }
}
