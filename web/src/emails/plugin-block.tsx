import type { ReactNode } from 'react';

import type { BlockLook } from '@vocator/plugin-kit/screen';
import { useWords } from '@vocator/ui-kit';

import type { PluginBlock as Block } from '../../../server/src/email-content.ts';
import { backgroundIn, resolveEmail, type Final } from '../../../server/src/email-style.ts';
import { ErrorBoundary } from '../error-boundary.tsx';
import { finalOf, Frame, type Tools } from './block-parts.tsx';
import { boxCss, classesOf, groupsOf, textCss } from './look.ts';
import { usePluginBlocks } from './plugin-blocks.tsx';
import { emailWords } from './words.ts';

/** A block that a plugin made. Vocator does everything around it. */
export function PluginBlock({
  block,
  label,
  tools,
}: {
  block: Block;
  label: string;
  tools: Tools;
}) {
  const text = useWords(emailWords);
  const known = usePluginBlocks().find(block);
  const { settings } = block;
  const pluginName = known?.pluginName ?? (block.pluginName || block.plugin);
  const note = (words: string) => (
    <p dir={document.documentElement.dir} className="v-tools p-6 text-center text-(--hint,#6b6b6b)">
      {words}
    </p>
  );
  const guard = (part: ReactNode, words: ReactNode) => (
    <ErrorBoundary retryOn={settings} instead={words}>
      {part}
    </ErrorBoundary>
  );
  if (!known?.screen) {
    const words = !known
      ? text.pluginGone(pluginName)
      : known.state === 'loading'
        ? text.pluginLoading
        : text.pluginFailed(pluginName);
    return (
      <Frame block={block} label={label} tools={tools} settings={<p>{words}</p>}>
        {note(words)}
      </Frame>
    );
  }
  const { Look, Settings } = known.screen;
  const final = finalOf(block, tools);
  const failed = text.pluginFailed(pluginName);
  return (
    <Frame
      block={block}
      label={label}
      tools={tools}
      settings={
        Settings &&
        guard(
          <Settings
            settings={settings}
            onChange={(change: object) =>
              tools.change(
                { ...block, settings: { ...settings, ...change } },
                `${block.id} ${Object.keys(change)}`,
              )
            }
          />,
          <p>{failed}</p>,
        )
      }
    >
      <div
        role="presentation"
        className={classesOf('plugin', block.id, block.style)}
        style={{ ...boxCss(final), ...textCss(final) }}
        // Someone who clicks on a link here wants to select the block.
        onClick={(event) => (event.target as HTMLElement).closest('a') && event.preventDefault()}
      >
        {guard(<Look settings={settings} look={lookOf(block, final, tools)} />, note(failed))}
      </div>
    </Frame>
  );
}

/** The same as the server gives to the plugin, see email-blocks/plugin.ts. */
function lookOf(block: Block, final: Final, { blocks, look, email, direction }: Tools): BlockLook {
  const { color, linkColor, font, fontSize, lineHeight, align } = final;
  const rightToLeft = direction === 'rtl';
  const [start, end] = rightToLeft ? (['right', 'left'] as const) : (['left', 'right'] as const);
  return {
    ...{ color, linkColor: linkColor ?? color, font, fontSize, rightToLeft },
    lineHeight: Math.round(fontSize * lineHeight),
    align: { start, end, center: 'center' as const }[align],
    background:
      final.background ??
      backgroundIn(look, email, groupsOf(blocks, { id: block.id })) ??
      resolveEmail(look, email).contentBackground,
  };
}
