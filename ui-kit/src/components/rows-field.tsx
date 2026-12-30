import { PlusIcon, TrashIcon } from '@phosphor-icons/react';
import { useRef } from 'react';

import { Button, IconButton } from './actions.tsx';
import { afterDraw } from './after-draw.ts';
import { FieldFrame, type FieldProps } from './field-frame.tsx';
import { Field } from './fields.tsx';
import { useLanguage, useText } from './language.tsx';

export interface RowsFieldProps extends Pick<FieldProps, 'label' | 'hint' | 'error'> {
  /** What is in each row. A row can be empty while someone types. */
  rows: string[];
  onChange: (rows: string[]) => void;
  /** What one row is, such as `Host 2`. It is read aloud. */
  rowLabel: (number: string) => string;
  /** On the button for a new row, such as "Add a host". */
  addLabel: string;
  /** What is wrong with a row, by its place in the list. */
  rowErrors?: Record<number, string>;
  /** At least one has to be filled in, so the last row stays. */
  required?: boolean;
  /** The most rows. */
  most?: number;
}

/** A list of short texts, such as websites or IP addresses, with a row for each. */
export function RowsField({
  label,
  hint,
  error,
  rows: given,
  onChange,
  rowLabel,
  addLabel,
  rowErrors = {},
  required,
  most = Infinity,
}: RowsFieldProps) {
  const text = useText();
  const { number } = useLanguage();
  const place = useRef<HTMLDivElement>(null);
  const rows = given.length || !required ? given : [''];
  /** Goes to a row, or to the button when there is none. */
  const focus = (index: number) =>
    afterDraw(() => {
      const inputs = place.current?.querySelectorAll('input');
      const button = place.current?.querySelector<HTMLElement>('[data-add]');
      (inputs?.[index] ?? button)?.focus();
    });
  return (
    <FieldFrame group {...{ label, hint, error }}>
      {() => (
        <div ref={place} className="flex flex-col gap-2">
          {rows.length > 0 && (
            <ul className="flex flex-col gap-2">
              {rows.map((row, index) => (
                // eslint-disable-next-line react/no-array-index-key -- A row has nothing of its own that stays the same while someone types.
                <li key={index} className="flex items-start gap-2">
                  <div className="min-w-0 grow">
                    <Field
                      hideLabel
                      dir="ltr"
                      autoComplete="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      label={rowLabel(number(index + 1))}
                      error={rowErrors[index]}
                      invalid={Boolean(error)}
                      value={row}
                      onChange={({ target }) => onChange(rows.with(index, target.value))}
                      onPaste={(event) => {
                        // A list from somewhere else becomes rows.
                        const parts = event.clipboardData
                          .getData('text')
                          .split(/[\s,]+/)
                          .filter(Boolean);
                        if (parts.length < 2 || row.trim()) {
                          return;
                        }
                        event.preventDefault();
                        const next = rows.toSpliced(index, 1, ...parts).slice(0, most);
                        onChange(next);
                        focus(Math.min(index + parts.length, next.length) - 1);
                      }}
                    />
                  </div>
                  {!(required && rows.length === 1) && (
                    <IconButton
                      type="button"
                      icon={TrashIcon}
                      label={text.remove(
                        row.trim() ? `\u2068${row.trim()}\u2069` : rowLabel(number(index + 1)),
                      )}
                      onClick={() => {
                        onChange(rows.toSpliced(index, 1));
                        focus(index);
                      }}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
          <Button
            type="button"
            kind="second"
            icon={PlusIcon}
            data-add
            className="self-start"
            disabled={rows.length >= most}
            onClick={() => {
              onChange([...rows, '']);
              focus(rows.length);
            }}
          >
            {addLabel}
          </Button>
        </div>
      )}
    </FieldFrame>
  );
}
