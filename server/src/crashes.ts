import { randomInt } from 'node:crypto';

import { Router } from 'express';
import { z } from 'zod';

import type { PluginContext } from '@vocator/plugin-kit/server';

import { fail } from './errors.ts';
import { version } from './server-status.ts';
import { sure } from './sure.ts';

/** Longer texts are cut off, so nobody can fill the log. */
const Crash = z.object({ screen: z.string(), error: z.string() });

/** Without letters and numbers that look like another one. */
const signs = 'CDFHJKMNPQRTVWXY234679';
const part = () => Array.from({ length: 4 }, () => signs[randomInt(signs.length)]).join('');

/** On one line, without what can hold something about a person: what is after a ? or #, and email addresses. */
const clean = (text: string, longest: number) =>
  text
    .slice(0, 2 * longest)
    .replace(/[?#][^\s|)]*/g, '')
    .replace(/[^\s@|()<>"']+@[^\s@|()<>"']+/g, '[email]')
    // Also what ends a line or changes the direction, or someone could write a line of their own.
    .replace(/[\p{C}\p{Z}]+/gu, ' ')
    .trim()
    .slice(0, longest);

const minute = 60_000;
const mostInMinute = 5;

/** Writes a crash of a screen in the log, with a code to find it by. It never says whose it was. */
export function crashesRouter({ allow }: Pick<PluginContext, 'allow'>) {
  const router = Router();
  const recent = new Map<string, number[]>();

  router.post('/', allow('signed-in'), ({ body, user }, response) => {
    const { screen, error } = Crash.parse(body);
    const now = Date.now();
    for (const [id, times] of recent) {
      if (times.every((time) => time <= now - minute)) {
        recent.delete(id);
      }
    }
    const { id } = sure(user);
    const times = (recent.get(id) ?? []).filter((time) => time > now - minute);
    if (times.length >= mostInMinute) {
      throw fail(429, 'Too many crashes at once.', 'too-many', 60);
    }
    recent.set(id, [...times, now]);

    const code = `${part()}-${part()}`;
    const at = new Date(now).toISOString();
    const [address, problem] = [clean(screen, 200), clean(error, 1000)];
    console.error(`Crash ${code} at ${at} in Vocator ${version} on ${address}: ${problem}`);
    response.json({ code });
  });
  return router;
}
