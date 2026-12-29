import { LinkBreakIcon, PencilSimpleIcon } from '@phosphor-icons/react';

import { useUser } from '@vocator/plugin-kit/screen';
import { Button, IconButton, useWords } from '@vocator/ui-kit';

import {
  expand,
  leavesOf,
  textOf,
  type PatternBlock as Pattern,
} from '../../../server/src/email-content.ts';
import { Frame, type BlockComponent, type Tools } from '../emails/block-parts.tsx';
import { patternWords } from './words.ts';

/** What is in a synced pattern, as the email shows it. Nobody can change it here. */
export function PatternBlock({
  Any,
  block,
  label,
  tools,
}: {
  Any: BlockComponent;
  block: Pattern;
  label: string;
  tools: Tools;
}) {
  const text = useWords(patternWords);
  const { may } = useUser();
  const pattern = tools.patterns.get(block.pattern);
  if (!pattern) {
    return (
      <Frame block={block} label={label} tools={tools} settings={<p>{text.gone}</p>}>
        <p dir={document.documentElement.dir} className="v-tools p-6 text-center text-[#6b6b6b]">
          {tools.patterns.has(block.pattern) ? text.gone : text.loading}
        </p>
      </Frame>
    );
  }
  const { id, name, blocks } = pattern;
  const inside = expand([block], new Map([[id, blocks]]));
  const words = leavesOf(inside).map((leaf) =>
    textOf(leaf)
      .map((part) => (part.type === 'text' ? part.text : part.fallback))
      .join(''),
  );
  const mayEdit = may('patterns.edit');
  const page = `/patterns/${id}`;
  const detach = () => tools.detach(block.id);
  return (
    <Frame
      block={block}
      label={text.blockName(label, name)}
      tools={tools}
      extra={
        <>
          {mayEdit && <IconButton icon={PencilSimpleIcon} label={text.edit} to={page} />}
          <IconButton icon={LinkBreakIcon} label={text.detach} onClick={detach} />
        </>
      }
      settings={
        <>
          <p className="font-semibold">
            <bdi>{name}</bdi>
          </p>
          <p className="text-small text-text-muted">{text.blockText}</p>
          {mayEdit && (
            <Button kind="second" icon={PencilSimpleIcon} to={page}>
              {text.edit}
            </Button>
          )}
          <Button type="button" kind="second" icon={LinkBreakIcon} onClick={detach}>
            {text.detach}
          </Button>
        </>
      }
    >
      {/* A screen reader skips what is inert. */}
      <p className="v-tools sr-only">{words.filter(Boolean).join(' ')}</p>
      <div inert>
        {inside.map((one) => (
          <Any key={one.id} block={one} tools={{ ...tools, ...still, blocks: inside }} />
        ))}
      </div>
    </Frame>
  );
}

/** The tools of blocks that only show how they look. */
const still: Partial<Tools> = {
  selected: undefined,
  side: null,
  dragged: undefined,
  several: new Set(),
  errorOf: () => [],
  change: () => {},
};
