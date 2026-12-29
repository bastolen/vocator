import { ArrowsClockwiseIcon, CaretRightIcon } from '@phosphor-icons/react';
import { useState, type PointerEvent } from 'react';

import { Button, cx, Dialog, Glyph, SearchField, useLanguage, useWords } from '@vocator/ui-kit';

import { matches } from '../emails/find.ts';
import { SmallPreview } from '../emails/small-preview.tsx';
import { words } from '../words.ts';
import type { Choice } from './use-patterns.ts';
import { patternWords } from './words.ts';

/** Up to this many patterns, all categories are open. */
const few = 12;

/** The patterns that have this in their name or category, or in the name of who brought them. */
export const findPatterns = (patterns: Choice[], typed: string) =>
  patterns.filter(({ name, category, from = '' }) => matches(typed, name, category, from));

interface ListProps {
  patterns: Choice[];
  onChoose: (pattern: Choice) => void;
  /** For where someone can drag them into the email. */
  onGrab?: (event: PointerEvent, pattern: Choice) => void;
}

/** The patterns under their category, which someone can open and close. */
export function PatternList(props: ListProps) {
  const text = useWords(patternWords);
  const { language, number } = useLanguage();
  const { patterns } = props;
  const names = [...new Set(patterns.map(({ category }) => category))].toSorted(
    // Those without a category come last.
    (a, b) => Number(!a) - Number(!b) || a.localeCompare(b, language),
  );
  if (names.length === 1 && !names[0]) {
    return <PatternCards {...props} label={text.patterns} />;
  }
  return (
    <div className="flex flex-col">
      {names.map((category) => {
        const inside = patterns.filter((pattern) => pattern.category === category);
        const title = category || text.noCategory;
        return (
          <details key={category} open={patterns.length <= few} className="group/category">
            <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-control font-semibold hover:bg-quiet-hover pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
              <Glyph
                mirror
                icon={CaretRightIcon}
                size={13}
                className="shrink-0 text-link transition-transform group-open/category:rotate-90 rtl:group-open/category:-rotate-90"
              />
              <bdi className="min-w-0 grow wrap-anywhere">{title}</bdi>
              <span className="pe-1 text-small font-normal text-text-muted">
                {number(inside.length)}
              </span>
            </summary>
            <div className="pt-1 pb-4">
              <PatternCards {...props} patterns={inside} label={title} />
            </div>
          </details>
        );
      })}
    </div>
  );
}

export function PatternCards({ patterns, onChoose, onGrab, label }: ListProps & { label: string }) {
  const text = useWords(patternWords);
  return (
    <ul
      aria-label={label}
      className="grid grid-cols-[repeat(auto-fill,minmax(min(180px,100%),1fr))] gap-3"
    >
      {patterns.map((pattern) => (
        <li key={pattern.id} className="min-w-0">
          <button
            type="button"
            onClick={() => onChoose(pattern)}
            onPointerDown={(event) => onGrab?.(event, pattern)}
            className={cx(
              'flex h-full w-full flex-col overflow-hidden rounded-control text-start shadow-[0_0_0_1px_var(--color-control-border)] select-none hover:bg-quiet-hover active:bg-quiet-pressed',
              onGrab && 'cursor-grab',
            )}
          >
            <span
              inert
              className="pointer-events-none relative block h-24 w-full shrink-0 overflow-hidden border-b border-line bg-white"
            >
              <SmallPreview
                large
                name={pattern.name}
                src={`/auth/api/patterns/${pattern.id}/preview?version=live`}
              />
            </span>
            <span className="block w-full px-2.5 py-2">
              <bdi className="block font-medium wrap-anywhere">{pattern.name}</bdi>
              {pattern.synced && (
                <span className="mt-0.5 flex items-center gap-1.5 text-small text-text-muted">
                  <Glyph icon={ArrowsClockwiseIcon} size={13} />
                  {text.synced}
                </span>
              )}
              {pattern.from && (
                <span className="mt-0.5 block text-small wrap-anywhere text-text-muted">
                  {text.from(`\u2068${pattern.from}\u2069`)}
                </span>
              )}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** For where there is no room for the list next to the email. */
export function ChoosePattern({
  patterns,
  onClose,
  onChoose,
}: {
  patterns: Choice[];
  onClose: () => void;
  onChoose: (pattern: Choice) => void;
}) {
  const text = useWords(patternWords);
  const own = useWords(words);
  const { number } = useLanguage();
  const [typed, setTyped] = useState('');
  const wanted = typed.trim();
  const found = wanted ? findPatterns(patterns, wanted) : patterns;
  return (
    <Dialog
      large
      width="wide"
      open
      onClose={onClose}
      title={text.insert}
      actions={
        <Button type="button" kind="second" onClick={onClose}>
          {own.cancel}
        </Button>
      }
    >
      {patterns.length > 5 && (
        <SearchField
          label={text.search}
          className="w-full"
          maxLength={200}
          value={typed}
          onChange={({ target }) => setTyped(target.value)}
        />
      )}
      {wanted && found.length > 0 ? (
        <PatternCards patterns={found} onChoose={onChoose} label={text.patterns} />
      ) : (
        !wanted && <PatternList patterns={patterns} onChoose={onChoose} />
      )}
      <p role="status" className={cx(found.length ? 'sr-only' : 'text-text-muted')}>
        {wanted && (found.length ? text.found(found.length, number(found.length)) : text.notFound)}
      </p>
    </Dialog>
  );
}
