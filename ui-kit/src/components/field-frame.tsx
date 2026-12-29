import { WarningIcon } from '@phosphor-icons/react';
import { useId, type ReactNode } from 'react';

import { cx, Glyph } from './base.tsx';

/** What every field has. */
export interface FieldProps {
  label: string;
  /** One line of help under the field. */
  hint?: ReactNode;
  /** What is wrong and how to fix it. Replaces the hint. */
  error?: string;
  /** Hides the label from view, for a field inside a sentence such as a `Rule`. It is still read aloud. */
  hideLabel?: boolean;
  /** Marks the field without a text of its own, when a `Notice` above the form says what is wrong. */
  invalid?: boolean;
  /** A higher field with larger text: 44 for a dialog or a short form, 48 for the login screen. */
  height?: 44 | 48;
}

export type Labelled<T> = FieldProps & Omit<T, keyof FieldProps>;

export const box =
  'min-h-10 w-full rounded-control border bg-field px-3 text-body text-text placeholder:text-text-muted disabled:border-line disabled:bg-surface-strong disabled:text-disabled-text max-sm:min-h-11 max-sm:text-base';

/** The style for the `height` of a field. */
export const tall = (height?: number) => (height ? { minHeight: height, fontSize: 16 } : undefined);

export const edge = (error?: string | boolean) =>
  error ? 'border-danger shadow-[0_0_0_1px_var(--color-danger)]' : 'border-control-border';

/** Puts the label above a field and the help or the error below it. */
export function FieldFrame({
  label,
  hint,
  error,
  hideLabel,
  invalid,
  aside,
  warning,
  group,
  children,
}: FieldProps & {
  /** A link at the other end of the label, such as "Forgot it?". */
  aside?: ReactNode;
  /** What someone may want to change, but does not have to. Stands next to the hint. */
  warning?: string;
  /** For several controls that are one answer. Each of them then needs a name of its own. */
  group?: boolean;
  children: (field: {
    id: string;
    'aria-describedby'?: string;
    'aria-invalid'?: true;
  }) => ReactNode;
}) {
  const id = useId();
  const note = error ?? hint;
  const notes = [note && `${id}-note`, warning && `${id}-warning`].filter(Boolean).join(' ');
  const Name = group ? 'span' : 'label';
  const name = (
    <Name
      id={`${id}-label`}
      htmlFor={group ? undefined : id}
      className={hideLabel ? 'sr-only' : 'text-[13.5px] leading-[18px] font-semibold'}
    >
      {label}
    </Name>
  );
  return (
    <div
      {...(group && {
        role: 'group',
        'aria-labelledby': `${id}-label`,
        'aria-describedby': notes || undefined,
      })}
      className={cx('flex flex-col gap-1.5', hideLabel ? 'min-w-0' : 'w-full')}
    >
      {aside ? (
        <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          {name}
          {aside}
        </span>
      ) : (
        name
      )}
      {children({
        id,
        'aria-describedby': notes || undefined,
        'aria-invalid': error || invalid ? true : undefined,
      })}
      {/* A mistake is read aloud when it shows up. The hint is only read with the field. */}
      <div aria-live="polite" className="contents">
        {error && (
          <p id={`${id}-note`} className="flex items-start gap-1.5 text-small text-danger">
            <Glyph icon={WarningIcon} size={15} className="mt-px" />
            {error}
          </p>
        )}
        {warning && (
          <p id={`${id}-warning`} className="flex items-start gap-1.5 text-small text-warning">
            <Glyph icon={WarningIcon} size={15} className="mt-px" />
            {warning}
          </p>
        )}
      </div>
      {!error && hint && (
        <p id={`${id}-note`} className="text-small text-text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

/** For a field that is a button: its name is the label with the value, so both are read aloud. */
export const opens = ({
  id,
  'aria-describedby': note,
}: {
  id: string;
  'aria-describedby'?: string;
}) => ({
  id,
  'aria-describedby': note,
  'aria-labelledby': `${id}-label ${id}-value`,
});

export const searchBar =
  'mb-1.5 flex h-[38px] items-center gap-2 border-b border-line px-3 focus-within:shadow-[inset_0_-2px_0_var(--color-action)]';
