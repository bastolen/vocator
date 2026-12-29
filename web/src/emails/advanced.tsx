import { CaretRightIcon } from '@phosphor-icons/react';
import { useId, useState } from 'react';

import { Checkbox, cx, Glyph, SelectField, Stack, useWords } from '@vocator/ui-kit';

import { opensWays, type OpensWay } from '../../../server/src/email-following.ts';
import type { Content } from './draft.ts';
import { emailWords } from './words.ts';

/** What most people never change. Closed, it says what is chosen. */
export function Advanced({
  usual,
  content: { opens, clicks = true },
  onChange,
}: {
  /** What the settings of Vocator say about opens. */
  usual: OpensWay;
  content: Content;
  onChange: (change: Partial<Content>) => void;
}) {
  const text = useWords(emailWords);
  const id = useId();
  const [open, setOpen] = useState(false);
  const way = opens ?? 'default';
  const chosen = opens ? text.opensWays[opens] : text.usual(text.opensWays[usual]);
  return (
    <section>
      <h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
          className="flex w-full flex-wrap items-center gap-x-3 rounded-control py-1 text-start"
        >
          <Glyph
            mirror={!open}
            icon={CaretRightIcon}
            size={16}
            className={cx('text-link', open && 'rotate-90')}
          />
          <span className="font-semibold">{text.advanced}</span>
          {!open && (
            <span className="text-text-muted max-sm:basis-full max-sm:ps-7">
              {text.advancedNow(chosen, clicks)}
            </span>
          )}
        </button>
      </h2>
      <div id={id} hidden={!open} className="pt-5">
        <Stack className="gap-5!">
          <SelectField
            label={text.opens}
            hint={text.opensHints[opens ?? usual]}
            options={[
              { value: 'default', label: text.usual(text.opensWays[usual]) },
              ...opensWays.map((value) => ({ value, label: text.opensWays[value] })),
            ]}
            value={way}
            onChange={(value) =>
              onChange({ opens: value === 'default' ? undefined : (value as OpensWay) })
            }
          />
          <Checkbox
            label={text.followClicks}
            hint={text.followClicksHint}
            checked={clicks}
            // Without the choice, clicks are followed.
            onChange={({ target }) => onChange({ clicks: target.checked ? undefined : false })}
          />
        </Stack>
      </div>
    </section>
  );
}
