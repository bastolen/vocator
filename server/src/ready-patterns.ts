import type { Generated, Kysely } from 'kysely';

import type { Database, EmailPattern } from '@vocator/plugin-kit/server';

import type { Block, PatternContent } from './email-content.ts';
import { ownLook } from './email-style.ts';
import { sure } from './sure.ts';
import {
  prepare,
  readPattern,
  ThemeError,
  type AboutPattern,
  type ThemeProblem,
} from './theme-file.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    themePatterns: {
      id: Generated<string>;
      themeId: string;
      about: AboutPattern;
      content: PatternContent;
    };
  }
}

/** A pattern that came with a theme or a plugin. Nobody can change it, only insert it. */
export interface ReadyPattern {
  /** The id in the table, or `hello:welcome` for one of a plugin. */
  id: string;
  about: AboutPattern;
  /** Who brought it. */
  from: string;
  fromNames: Record<string, string>;
  /** Only for emails with this theme, because it can use the colors and fonts of it. */
  theme?: string;
  /** The permissions for the blocks that are in it. */
  needs: string[];
  blocks: Block[];
}

/** The patterns of all plugins, and those of the themes that someone can choose. */
export async function listReady(db: Kysely<Database>, ofPlugins: ReadyPattern[], id?: string) {
  if (id?.includes(':')) {
    return ofPlugins.filter((pattern) => pattern.id === id);
  }
  const ofThemes = await db
    .selectFrom('themePatterns')
    .innerJoin('themes', 'themes.id', 'themeId')
    .select(['themePatterns.id', 'about', 'content', 'themeId', 'theme'])
    .where('deletedAt', 'is', null)
    .$if(id !== undefined, (query) => query.where('themePatterns.id', '=', sure(id)))
    .execute();
  return [
    ...ofThemes.map(({ id, about, content, themeId, theme }): ReadyPattern => ({
      ...{ id, about, from: theme.name, fromNames: theme.names ?? {} },
      ...{ theme: themeId, needs: [] },
      blocks: content.blocks,
    })),
    ...(id === undefined ? ofPlugins : []),
  ];
}

/** What a plugin says about itself and its blocks in its package.json. */
interface From {
  id: string;
  title: string;
  titles: Record<string, string>;
  blocks: { key: string; title: string; permission?: string }[];
}

/** Checks a pattern of a plugin. Throws an error with what is wrong, for whoever makes the plugin. */
export function readPluginPattern(key: string, pattern: EmailPattern, from: From): ReadyPattern {
  if (!/^[a-z][\w-]{0,99}$/i.test(key)) {
    throw new Error(`"${key}" cannot be the key of a pattern.`);
  }
  const needs = new Set<string>();
  /** Fills in what Vocator knows of the blocks of the plugin itself. */
  const complete = (value: unknown): unknown => {
    if (Array.isArray(value)) {
      return value.map(complete);
    }
    if (typeof value !== 'object' || !value) {
      return value;
    }
    if (!('type' in value) || value.type !== 'plugin') {
      return Object.fromEntries(
        Object.entries(value).map(([key, inside]) => [key, complete(inside)]),
      );
    }
    const block = value as { block?: string };
    const known = from.blocks.find(({ key }) => key === block.block);
    if (!known) {
      throw new Error(`The pattern "${key}" has a block "${block.block}" that is not there.`);
    }
    if (known.permission) {
      needs.add(known.permission);
    }
    return { ...value, plugin: from.id, pluginName: from.title, name: known.title };
  };
  const problems: ThemeProblem[] = [];
  // A plugin has no pictures, so a path stays what it is and is refused.
  const ready = prepare(complete(structuredClone(pattern)), (path) => path);
  const read = readPattern(ready, `pattern "${key}"`, ownLook, new Map(), problems);
  if (!read || problems.length) {
    throw new Error(
      new ThemeError(problems).message.replace('The theme is not right. ', 'Wrong in '),
    );
  }
  return {
    ...{ id: `${from.id}:${key}`, about: read.about, needs: [...needs] },
    ...{ from: from.title, fromNames: from.titles, blocks: read.content.blocks },
  };
}
