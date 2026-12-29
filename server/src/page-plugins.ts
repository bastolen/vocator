import type { Unchecked, PageBlock, PageTools } from '@vocator/plugin-kit/server';

import {
  hasOtherFields,
  hasPageBlocks,
  type Block,
  type KnownFields,
  type PluginBlock,
  type Problem,
} from './email-content.ts';
import { ownProblems, pluginBlocksIn, reasonOf, type PluginBlocks } from './plugin-blocks.ts';

/** What the package.json of a plugin says about a block for landing pages. */
export interface PageBlockInfo {
  /** Whether the script of the plugin has to be on a page with this block. */
  script: boolean;
  /** The websites that the block gets data from, and those it shows in a frame. */
  websites: { data: string[]; frames: string[] };
}

export interface KnownPageBlock extends PageBlockInfo {
  plugin: string;
  block: PageBlock<Unchecked>;
}

/** Where browsers get the script of a plugin for landing pages. Everyone may load it. */
export const pluginPath = (plugin: string) => `/assets/plugins/${plugin}/`;

/** The HTML of the block, for in a page. Throws when the plugin makes a mistake. */
export function drawPageBlock(
  block: PluginBlock,
  { block: known }: KnownPageBlock,
  tools: PageTools,
) {
  const html = known.draw(known.settings.parse(block.settings), tools);
  if (typeof html !== 'string') {
    throw new Error('draw did not give a text with HTML.');
  }
  return html;
}

/**
 * What is wrong with the blocks of plugins on a page. With `drawing`, only what keeps a block from
 * the page, so not what someone still has to fill in.
 */
export function findPagePluginProblems(
  blocks: Block[],
  plugins: PluginBlocks,
  only?: 'drawing',
): Problem[] {
  return pluginBlocksIn(blocks).flatMap((block): Problem[] => {
    const known = plugins.findPage(block);
    if (!known) {
      if (plugins.find(block)) {
        return [{ at: block.id, problem: 'only-emails' }];
      }
      return [{ at: block.id, problem: 'plugin', detail: block.pluginName || block.plugin }];
    }
    const problems = ownProblems(block, known.block);
    const serious = problems.filter(({ problem }) => problem !== 'own');
    if (serious.length) {
      return serious;
    }
    try {
      drawPageBlock(block, known, trying);
    } catch (error) {
      console.error(`The block ${block.plugin}/${block.block} of a plugin has a mistake.`, error);
      return [{ at: block.id, problem: 'broken', detail: reasonOf(error) }];
    }
    return only ? [] : problems;
  });
}

/** For only finding out whether it works. */
const trying: PageTools = {
  text: () => 'x',
  link: (address) => address,
  look: {
    ...{ color: '#000000', linkColor: '#000000', background: '#ffffff', font: 'sans-serif' },
    ...{ fontSize: 16, lineHeight: 25, align: 'left', rightToLeft: false },
  },
};

const placesOf = (blocks: Block[], plugins: PluginBlocks) =>
  pluginBlocksIn(blocks).map((block) => ({
    email: Boolean(plugins.find(block)),
    page: Boolean(plugins.findPage(block)),
  }));

/** Whether only a landing page can have these blocks. Of a plugin that is gone, nobody knows it. */
export const isOnlyForPages = (blocks: Block[], plugins: PluginBlocks) =>
  hasPageBlocks(blocks) || placesOf(blocks, plugins).some(({ email, page }) => page && !email);

/** The same for only an email. A page can have some merge tags, see `readPageKnown`. */
export const isOnlyForEmails = (blocks: Block[], plugins: PluginBlocks, onPages: KnownFields) =>
  hasOtherFields(blocks, onPages) ||
  placesOf(blocks, plugins).some(({ email, page }) => email && !page);

export const limitsOf = (blocks: Block[], plugins: PluginBlocks, onPages: KnownFields) => ({
  onlyPages: isOnlyForPages(blocks, plugins),
  onlyEmails: isOnlyForEmails(blocks, plugins, onPages),
});
