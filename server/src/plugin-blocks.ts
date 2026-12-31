import type { EmailBlock, MergeValues, PageBlock } from '@vocator/plugin-kit/server';

import type { Block, PluginBlock, Problem } from './email-content.ts';
import { leavesOf } from './email-content.ts';
import type { MergeSource } from './merge-sources.ts';
import type { KnownPageBlock } from './page-plugins.ts';
import type { ReadyPattern } from './ready-patterns.ts';

/** The blocks, patterns and sources of merge tags that plugins add to the editor. */
export interface PluginBlocks {
  add(plugin: string, key: string, block: EmailBlock): void;
  find(block: PluginBlock): EmailBlock | undefined;
  addPage(key: string, block: KnownPageBlock): void;
  /** Of a block or of its name, such as `hello/countdown`. */
  findPage(block: PluginBlock | string): KnownPageBlock | undefined;
  /** The MJML components that plugins bring. */
  components: () => unknown[];
  patterns: ReadyPattern[];
  sources: MergeSource[];
  /** What fills in the fields of a source for a contact, by the id of the source. */
  values: Map<string, MergeValues>;
}

export function createPluginBlocks(): PluginBlocks {
  const known = new Map<string, EmailBlock>();
  const onPages = new Map<string, KnownPageBlock>();
  return {
    add: (plugin, key, block) => void known.set(`${plugin}/${key}`, block),
    find: (block) => known.get(nameOf(block)),
    addPage: (key, block) => void onPages.set(`${block.plugin}/${key}`, block),
    findPage: (block) => onPages.get(typeof block === 'string' ? block : nameOf(block)),
    components: () => [...known.values()].flatMap(({ components = [] }) => components),
    patterns: [],
    sources: [],
    values: new Map(),
  };
}

/** What is needed to make the HTML of an email, besides the email itself. */
export interface Maker {
  /** The address of this Vocator, for the pictures in an email. */
  publicUrl: string;
  /** Also the address of the landing pages, because links to files can have that one too. */
  sites?: () => Promise<string[]>;
  plugins: PluginBlocks;
}

export const nameOf = ({ plugin, block }: Pick<PluginBlock, 'plugin' | 'block'>) =>
  `${plugin}/${block}`;

export const pluginBlocksIn = (blocks: Block[]) =>
  leavesOf(blocks).filter((block): block is PluginBlock => block.type === 'plugin');

/** What is wrong with a block of a plugin in an email. */
export function findOwnProblems(block: PluginBlock, plugins?: PluginBlocks): Problem[] {
  const { id: at } = block;
  const known = plugins?.find(block);
  if (known) {
    return ownProblems(block, known);
  }
  if (plugins?.findPage(block)) {
    return [{ at, problem: 'only-pages' }];
  }
  return [{ at, problem: 'plugin', detail: block.pluginName || block.plugin }];
}

/** What a plugin says about one of its blocks. */
export function ownProblems(
  { id: at, settings }: PluginBlock,
  known: Pick<EmailBlock | PageBlock, 'settings' | 'findProblems'>,
): Problem[] {
  try {
    const problems = known.findProblems?.(known.settings.parse(settings)) ?? [];
    return problems.map(({ text, texts }) => ({
      ...{ at, problem: 'own' as const, detail: text },
      ...(texts && { details: texts }),
    }));
  } catch (error) {
    return [{ at, problem: 'broken', detail: reasonOf(error) }];
  }
}

/** Zod puts everything that is wrong in one long message. */
export const reasonOf = (error: unknown) => {
  const { issues, message } = (error ?? {}) as { issues?: { message: string }[]; message?: string };
  return String(issues?.[0]?.message ?? message ?? error).slice(0, 300);
};
