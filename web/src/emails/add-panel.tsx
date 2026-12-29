import { useId, useMemo, useState, type PointerEvent } from 'react';

import { useUser } from '@vocator/plugin-kit/screen';
import { Button, cx, SearchField, SidePanel, useLanguage, useWords } from '@vocator/ui-kit';

import { isPageKind } from '../../../server/src/email-content.ts';
import { isMac } from '../device.ts';
import { Tiles, type TileGroup } from '../editor/tiles.tsx';
import { findPatterns, PatternCards, PatternList } from '../patterns/choose-pattern.tsx';
import type { Choice } from '../patterns/use-patterns.ts';
import { patternWords } from '../patterns/words.ts';
import { sure } from '../sure.ts';
import { blockIcons } from './block-parts.tsx';
import type { Added, NewKind, PluginKind } from './blocks.ts';
import { matches } from './find.ts';
import { useEditorWords, usePageBlocks } from './in-page.ts';
import { usePluginBlocks } from './plugin-blocks.tsx';
import type { Dragged } from './use-drag.ts';
import { emailWords } from './words.ts';

/** The kinds of blocks that someone can add, with what belongs together in one group. */
export const kindGroups = [
  {
    group: 'text',
    kinds: ['heading', 'text', 'list', 'quote', 'pullQuote', 'table', 'details', 'preformatted'],
  },
  { group: 'media', kinds: ['image', 'gallery', 'cover', 'video'] },
  {
    group: 'design',
    kinds: ['button', 'columns', 'section', 'line', 'spacer', 'social', 'menu', 'form'],
  },
] as const satisfies { group: string; kinds: NewKind[] }[];

/** The groups with only what fits here: an email cannot have a menu or a form. */
export function useKinds() {
  const isPage = usePageBlocks();
  return useMemo(() => {
    const groups = kindGroups.map(({ group, kinds }) => ({
      group,
      kinds: (kinds as readonly NewKind[]).filter((kind) => isPage || !isPageKind(kind)),
    }));
    return { groups, kinds: groups.flatMap(({ kinds }) => kinds) };
  }, [isPage]);
}

/** Everything someone can add to an email, next to it. */
export function AddPanel({
  patterns,
  pluginKinds,
  onAdd,
  onPattern,
  onGrab,
  onLeave,
  isLow,
  className,
}: {
  patterns: Choice[];
  /** The blocks that plugins add. */
  pluginKinds: PluginKind[];
  onAdd: (type: Added) => void;
  onPattern: (pattern: Choice) => void;
  onGrab: (event: PointerEvent, what: Dragged, label: string) => void;
  /** Someone goes back to the email from the search. */
  onLeave: () => void;
  /** Then the search scrolls along, or there is hardly any room for the blocks. */
  isLow?: boolean;
  className?: string;
}) {
  const text = useEditorWords(emailWords);
  const ofPattern = useWords(patternWords);
  const { number } = useLanguage();
  const mayView = useUser().may('patterns.view');
  const [shown, setShown] = useState<'blocks' | 'patterns'>('blocks');
  const [typed, setTyped] = useState('');
  const wanted = typed.trim();
  const { iconOf } = usePluginBlocks();
  const { groups: kindGroupsHere } = useKinds();
  const searchId = useId();

  const groups: TileGroup<Added>[] = [
    ...kindGroupsHere.map(({ group, kinds }) => ({
      ...{ id: group, title: text.kindGroups[group] },
      kinds: kinds.map((type) => ({ type, name: text.kinds[type], icon: blockIcons[type] })),
    })),
    // Those of each plugin together, after the ones of Vocator.
    ...[...Map.groupBy(pluginKinds, ({ plugin }) => plugin)].map(([id, kinds]) => ({
      ...{ id: `plugin ${id}`, title: sure(kinds[0]).pluginName },
      kinds: kinds.map((type) => ({ type, name: type.name, icon: iconOf(type) })),
    })),
  ]
    .map((group) => ({
      ...group,
      kinds: group.kinds.filter(({ name }) => matches(wanted, name, group.title)),
    }))
    .filter(({ kinds }) => kinds.length);
  const found = wanted ? findPatterns(patterns, wanted) : [];
  const counts = {
    blocks: groups.reduce((sum, { kinds }) => sum + kinds.length, 0),
    patterns: found.length,
  };
  const open = mayView ? shown : 'blocks';
  const other = open === 'blocks' ? 'patterns' : 'blocks';
  const count = counts[open];
  const nothing = open === 'blocks' ? text.noBlockFound : ofPattern.notFound;

  const tiles = <Tiles groups={groups} onAdd={onAdd} onGrab={onGrab} />;
  const ofPatterns = {
    onChoose: onPattern,
    onGrab: (event: PointerEvent, { id, name, synced, types }: Choice) =>
      event.pointerType === 'mouse' &&
      onGrab(event, { pattern: id, types: synced ? ['pattern'] : (types ?? []) }, name),
  };

  return (
    <SidePanel
      title={text.addBlock}
      width={248}
      className={cx(!mayView && isLow && 'relative overflow-y-auto', className)}
      tabs={
        mayView
          ? {
              label: text.whatToAdd,
              tabs: [
                {
                  ...{ id: 'blocks', title: text.kindsOfBlocks },
                  count: wanted ? counts.blocks : undefined,
                },
                {
                  ...{ id: 'patterns', title: ofPattern.patterns },
                  count: wanted ? counts.patterns : undefined,
                },
              ],
              value: open,
              onChange: setShown,
            }
          : undefined
      }
    >
      <SearchField
        id={searchId}
        data-search
        aria-keyshortcuts="Meta+/ Control+/"
        label={mayView ? text.searchAll : text.searchBlocks}
        // The panel is too narrow for all of it.
        placeholder={`${text.search} (\u2066${isMac ? '⌘/' : 'Ctrl+/'}\u2069)`}
        className="w-full shrink-0"
        maxLength={200}
        value={typed}
        onChange={({ target }) => setTyped(target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') {
            return;
          }
          event.preventDefault();
          if (!typed) {
            return onLeave();
          }
          setTyped('');
        }}
      />
      <p role="status" className="sr-only">
        {wanted && (count ? ofPattern.found(count, number(count)) : nothing)}
      </p>
      {/* Only this part scrolls, so the search stays in view. */}
      <div
        key={wanted ? `${open} found` : open}
        className={cx(
          'flex flex-col gap-5 pt-1',
          isLow ? 'shrink-0' : 'relative -mx-5 -mb-5 min-h-0 grow overflow-y-auto px-5 pb-5',
        )}
      >
        {wanted && !count ? (
          <>
            <p aria-hidden className="text-text-muted">
              {nothing}
            </p>
            {counts[other] > 0 && (
              <Button
                kind="second"
                size="small"
                onClick={() => {
                  setShown(other);
                  // This button goes away, and the keyboard would start again at the top of the page.
                  document.getElementById(searchId)?.focus();
                }}
              >
                {text.showFound(other, counts[other], number(counts[other]))}
              </Button>
            )}
          </>
        ) : wanted ? (
          open === 'blocks' ? (
            tiles
          ) : (
            <PatternCards patterns={found} label={ofPattern.patterns} {...ofPatterns} />
          )
        ) : open === 'patterns' ? (
          patterns.length ? (
            <PatternList patterns={patterns} {...ofPatterns} />
          ) : (
            <p className="text-text-muted">{ofPattern.noneToInsert}</p>
          )
        ) : (
          <>
            {tiles}
            <p className="mt-auto border-t border-line pt-4 text-small text-text-muted">
              {text.howToMove}
            </p>
          </>
        )}
      </div>
    </SidePanel>
  );
}
