import { useState, type PointerEvent } from 'react';

import { cx, SearchField, SidePanel, useLanguage, useWords } from '@vocator/ui-kit';

import { isMac } from '../device.ts';
import { Tiles, type TileGroup } from '../editor/tiles.tsx';
import { matches } from '../emails/find.ts';
import type { Dragged } from '../emails/use-drag.ts';
import { emailWords } from '../emails/words.ts';
import { sure } from '../sure.ts';
import { kindGroups, type FormAdded } from './blocks.ts';
import { formIcons } from './form-block.tsx';
import { usePluginQuestions } from './plugin-questions.tsx';
import { formWords } from './words.ts';

/** Everything someone can add to a form, with that of each plugin together at the end. */
export function useKindGroups(): TileGroup<FormAdded>[] {
  const text = useWords(formWords);
  const { kinds, iconOf } = usePluginQuestions();
  return [
    ...kindGroups.map(({ group, kinds }) => ({
      ...{ id: group, title: text.groups[group] },
      kinds: kinds.map((type) => ({ type, name: text.kinds[type], icon: formIcons[type] })),
    })),
    ...[...Map.groupBy(kinds, ({ plugin }) => plugin)].map(([id, kinds]) => ({
      ...{ id: `plugin ${id}`, title: sure(kinds[0]).pluginName },
      kinds: kinds.map((type) => ({ type, name: type.kind, icon: iconOf(type) })),
    })),
  ];
}

/** The questions that someone can add, next to the form. */
export function QuestionPanel({
  onAdd,
  onGrab,
  onLeave,
  isLow,
  className,
}: {
  onAdd: (type: FormAdded) => void;
  onGrab: (event: PointerEvent, what: Dragged<FormAdded>, label: string) => void;
  /** Someone goes back to the form from the search. */
  onLeave: () => void;
  /** Then the search scrolls along, or there is hardly any room for the questions. */
  isLow?: boolean;
  className?: string;
}) {
  const text = useWords(formWords);
  const { search } = useWords(emailWords);
  const { number } = useLanguage();
  const [typed, setTyped] = useState('');
  const wanted = typed.trim();
  const groups = useKindGroups()
    .map((group) => ({
      ...group,
      kinds: group.kinds.filter(({ name }) => matches(wanted, name, group.title)),
    }))
    .filter(({ kinds }) => kinds.length);
  const count = groups.reduce((sum, { kinds }) => sum + kinds.length, 0);
  return (
    <SidePanel
      title={text.add}
      width={248}
      className={cx(isLow && 'relative overflow-y-auto', className)}
    >
      <SearchField
        data-search
        aria-keyshortcuts="Meta+/ Control+/"
        label={text.searchKinds}
        placeholder={`${search} (\u2066${isMac ? '⌘/' : 'Ctrl+/'}\u2069)`}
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
        {wanted && (count ? text.kindsFound(count, number(count)) : text.noKindFound)}
      </p>
      {/* Only this part scrolls, so the search stays in view. */}
      <div
        key={wanted ? 'found' : 'all'}
        className={cx(
          'flex flex-col gap-5 pt-1',
          isLow ? 'shrink-0' : 'relative -mx-5 -mb-5 min-h-0 grow overflow-y-auto px-5 pb-5',
        )}
      >
        {wanted && !count && (
          <p aria-hidden className="text-text-muted">
            {text.noKindFound}
          </p>
        )}
        <Tiles groups={groups} onAdd={onAdd} onGrab={onGrab} />
        {!wanted && (
          <p className="mt-auto border-t border-line pt-4 text-small text-text-muted">
            {text.howToMove}
          </p>
        )}
      </div>
    </SidePanel>
  );
}
