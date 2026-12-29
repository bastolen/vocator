import type { Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { sure } from '../sure.ts';

/**
 * Something in the panel with developer tools. Each file in `tools` has one as its default export,
 * and is found by itself. It may only add to the database. It never changes or deletes what a
 * person made, but may add to what another tool made.
 */
export interface Tool {
  /** What it adds, such as "Contacts". */
  title: string;
  /** A few words, so it fits on one line. */
  description: string;
  /** Its place in the panel. Without one it comes after the others, by title. */
  order?: number;
  /** How many someone gets when they do not choose. */
  count: number;
  /**
   * Adds this many, at most 1,000. For more it runs several times, so the panel can show how far it
   * is. When there can be fewer, it gives how many there were.
   */
  add: (db: Kysely<Database>, count: number) => Promise<number | void>;
}

export const mostAtOnce = 1000;

/** From 0 up to `below`. */
export const random = (below: number) => Math.floor(Math.random() * below);
export const pick = <T>(list: readonly T[]) => sure(list[random(list.length)]);
/** Null for some, because real data has gaps. */
export const maybe = <T>(share: number, make: () => T) => (Math.random() < share ? make() : null);
/** Different every time, for what can be in the database only once. */
export const unique = () => crypto.randomUUID().slice(-12);
export const newRevision = () => crypto.randomUUID().replaceAll('-', '');

const day = 86_400_000;
/** A moment in the last three years, more often a recent one. */
export const past = () => new Date(Date.now() - Math.random() ** 2 * 3 * 365 * day);
/** A moment since another one, more often a recent one. */
export const since = (from: Date) =>
  new Date(Date.now() - Math.random() ** 2 * (Date.now() - from.getTime()));
