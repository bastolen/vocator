import {
  CalendarBlankIcon,
  CaretDownIcon,
  CaretLeftIcon,
  CaretRightIcon,
  CheckIcon,
  EyeIcon,
  EyeSlashIcon,
  MagnifyingGlassIcon,
  UploadSimpleIcon,
  WarningIcon,
  XIcon,
} from '@phosphor-icons/react';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { flushSync } from 'react-dom';

import { IconButton } from './actions.tsx';
import { cx, Glyph, type Icon } from './base.tsx';
import { Count, PersonChip, Tag } from './labels.tsx';
import { readsRightToLeft, useLanguage, useText } from './language.tsx';
import { floating, Floating, FoundCount, useActiveInView } from './menus.tsx';
import { Options, optionId } from './select.tsx';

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

/** One line of text. Also for email, web addresses and phone numbers: set `type`. */
export function Field({
  label,
  hint,
  error,
  hideLabel,
  invalid,
  height,
  before,
  after,
  className,
  ...props
}: Labelled<ComponentProps<'input'>> & {
  /** Fixed text in front, such as "https://". */
  before?: string;
  /** Fixed text behind, such as "@ateliernoord.nl". */
  after?: string;
}) {
  // Addresses and phone numbers read from left to right in every language.
  const leftToRight =
    ['email', 'url', 'tel'].includes(props.type ?? '') ||
    /[@/.]/.test(`${before ?? ''}${after ?? ''}`)
      ? 'ltr'
      : undefined;
  return (
    <FieldFrame label={label} hint={hint} error={error} hideLabel={hideLabel} invalid={invalid}>
      {(field) =>
        before || after ? (
          <span
            dir={leftToRight}
            style={tall(height)}
            className={cx(
              box,
              edge(error ?? invalid),
              'flex items-center focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-action',
              className,
            )}
          >
            {before && <span className="text-text-muted">{before}</span>}
            <input
              {...props}
              {...field}
              className="min-w-0 grow bg-transparent px-0.5 py-2 outline-none"
            />
            {after && <span className="text-text-muted">{after}</span>}
          </span>
        ) : (
          <input
            dir={leftToRight}
            {...props}
            {...field}
            style={tall(height)}
            className={cx(
              box,
              edge(error ?? invalid),
              'read-only:border-line read-only:bg-surface-tint rtl:text-right',
              className,
            )}
          />
        )
      }
    </FieldFrame>
  );
}

/** Several lines of text. With `maxLength` it says how much room is left. */
export function TextArea({
  label,
  hint,
  error,
  hideLabel,
  aside,
  className,
  rows = 4,
  onChange,
  ...props
}: Labelled<ComponentProps<'textarea'>> & {
  /** A link or a button at the other end of the label. */
  aside?: ReactNode;
}) {
  const [typed, setTyped] = useState(String(props.defaultValue ?? ''));
  const { length } = String(props.value ?? typed);
  const left = props.maxLength && props.maxLength - length;
  const text = useText();
  const { number } = useLanguage();
  return (
    <FieldFrame
      label={label}
      hint={
        left === undefined ? (
          hint
        ) : (
          <>
            {hint} {text.charactersLeft(left, number(left))}
          </>
        )
      }
      error={error}
      hideLabel={hideLabel}
      aside={aside}
    >
      {(field) => (
        <textarea
          {...props}
          {...field}
          rows={rows}
          onChange={(event) => {
            setTyped(event.target.value);
            onChange?.(event);
          }}
          className={cx(box, edge(error), 'block py-2.5', className)}
        />
      )}
    </FieldFrame>
  );
}

export function PasswordField({
  label,
  hint,
  error,
  hideLabel,
  invalid,
  height,
  aside,
  ...props
}: Labelled<ComponentProps<'input'>> & {
  /** A link at the other end of the label, such as "Forgot it?". */
  aside?: ReactNode;
}) {
  const [visible, setVisible] = useState(false);
  const text = useText();
  return (
    <FieldFrame
      label={label}
      hint={hint}
      error={error}
      hideLabel={hideLabel}
      invalid={invalid}
      aside={aside}
    >
      {(field) => (
        <span className="relative">
          <input
            {...props}
            {...field}
            style={tall(height)}
            type={visible ? 'text' : 'password'}
            className={cx(box, edge(error ?? invalid), 'pe-12')}
          />
          <IconButton
            icon={visible ? EyeSlashIcon : EyeIcon}
            label={visible ? text.hidePassword : text.showPassword}
            onClick={() => setVisible(!visible)}
            className="absolute! inset-y-0 end-px my-auto"
          />
        </span>
      )}
    </FieldFrame>
  );
}

/** For choosing a password. A bar fills up until it is long enough. */
export function NewPasswordField({
  minLength = 12,
  onChange,
  ...props
}: Omit<ComponentProps<typeof PasswordField>, 'hint' | 'minLength'> & { minLength?: number }) {
  const [typed, setTyped] = useState(String(props.defaultValue ?? ''));
  const { length } = [...String(props.value ?? typed)];
  const text = useText();
  const { number } = useLanguage();
  const enough = length >= minLength;
  return (
    <PasswordField
      autoComplete="new-password"
      {...props}
      minLength={minLength}
      onChange={(event) => {
        setTyped(event.target.value);
        onChange?.(event);
      }}
      hint={
        <>
          <span className="mt-1 mb-1.5 block h-1.5 overflow-hidden rounded-[3px] bg-surface-strong forced-colors:border">
            <span
              className={cx(
                'block h-full rounded-[3px] transition-[width] forced-colors:bg-[Highlight]',
                enough ? 'bg-success' : 'bg-link',
              )}
              style={{ width: `${Math.min(100, (100 * length) / minLength)}%` }}
            />
          </span>
          {enough
            ? text.longEnough(length, number(length))
            : text.passwordLength(number(length), number(minLength))}
        </>
      }
    />
  );
}

/**
 * Code, such as custom CSS. Tab goes to the next field, as everywhere else.
 */
export function CodeField({
  line,
  error,
  className,
  ...props
}: Omit<ComponentProps<typeof TextArea>, 'aside' | 'dir' | 'ref'> & {
  /** The line that the error is about, counted from 1. */
  line?: number;
}) {
  const text = useText();
  const { number } = useLanguage();
  const area = useRef<HTMLTextAreaElement>(null);
  const wrong = error && line;
  function goToLine() {
    const lines = area.current!.value.split('\n');
    const start = lines.slice(0, line! - 1).join('\n').length + (line! > 1 ? 1 : 0);
    area.current!.focus();
    area.current!.setSelectionRange(start, start + (lines[line! - 1]?.length ?? 0));
  }
  return (
    <TextArea
      rows={8}
      spellCheck={false}
      autoCapitalize="off"
      autoCorrect="off"
      {...props}
      ref={area}
      dir="ltr"
      error={wrong ? text.onLine(number(line), error) : error}
      aside={
        wrong && (
          <button
            type="button"
            onClick={goToLine}
            className="min-h-6 text-small font-semibold text-link underline underline-offset-3 max-sm:min-h-11"
          >
            {text.goToLine(number(line))}
          </button>
        )
      }
      className={cx('font-mono text-[13.5px]', className)}
    />
  );
}

/** A number with its unit behind it, such as "30 days". */
export function NumberField({
  label,
  hint,
  error,
  hideLabel,
  unit,
  ...props
}: Labelled<ComponentProps<'input'>> & { unit?: string }) {
  return (
    <FieldFrame label={label} hint={hint} error={error} hideLabel={hideLabel}>
      {(field) => (
        <span className="flex items-center gap-2">
          <input {...props} {...field} type="number" className={cx(box, edge(error), 'max-w-24')} />
          {unit}
        </span>
      )}
    </FieldFrame>
  );
}

export const searchBar =
  'mb-1.5 flex h-[38px] items-center gap-2 border-b border-line px-3 focus-within:shadow-[inset_0_-2px_0_var(--color-action)]';

export interface ChoicesFieldProps extends FieldProps {
  options: { value: string; label: string; detail?: string }[];
  values: string[];
  onChange: (values: string[]) => void;
  placeholder?: string;
}

/** Picks several things from a list. The list stays open while you choose. */
export function ChoicesField({
  label,
  hint,
  error,
  hideLabel,
  options,
  values,
  onChange,
  placeholder,
}: ChoicesFieldProps) {
  const text = useText();
  const id = useId();
  const [query, setQuery] = useState('');
  const chosen = options.filter((option) => values.includes(option.value));
  const found = options.filter((option) =>
    option.label.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <FieldFrame label={label} hint={hint} error={error} hideLabel={hideLabel}>
      {(field) => (
        <>
          <button
            type="button"
            {...opens(field)}
            popoverTarget={id}
            aria-haspopup="dialog"
            className={cx(box, edge(error), 'flex items-center gap-2 text-start')}
          >
            <span id={`${field.id}-value`} className="flex min-w-0 grow items-center gap-2">
              <span className={cx('grow truncate', !chosen.length && 'text-text-muted')}>
                {chosen.map((option) => option.label).join(', ') ||
                  (placeholder ?? text.chooseSeveral)}
              </span>
              {chosen.length > 1 && <Count>{chosen.length}</Count>}
            </span>
            <Glyph icon={CaretDownIcon} size={14} />
          </button>
          <Floating
            id={id}
            role="dialog"
            aria-label={label}
            className="w-[300px] p-1.5"
            onOpen={(panel) => panel.querySelector('input')?.focus()}
            onClose={() => setQuery('')}
          >
            <div className={searchBar}>
              <Glyph icon={MagnifyingGlassIcon} size={16} className="text-text-muted" />
              <input
                aria-label={text.searchIn(label)}
                placeholder={text.search}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                className="min-w-0 grow bg-transparent outline-none placeholder:text-text-muted"
              />
            </div>
            {query && <FoundCount count={found.length} />}
            <div className="flex max-h-64 flex-col items-start overflow-y-auto px-3 pt-1 pb-2">
              {found.length === 0 && <p className="py-2 text-text-muted">{text.nothingFound}</p>}
              {found.map((option) => (
                <Checkbox
                  key={option.value}
                  label={option.label}
                  hint={option.detail}
                  checked={values.includes(option.value)}
                  onChange={(event) =>
                    onChange(
                      event.target.checked
                        ? [...values, option.value]
                        : values.filter((other) => other !== option.value),
                    )
                  }
                />
              ))}
            </div>
          </Floating>
        </>
      )}
    </FieldFrame>
  );
}

/** Searches a list while you type. */
export function SearchField({
  label,
  className,
  ...props
}: { label: string } & ComponentProps<'input'>) {
  return (
    <span className={cx('relative inline-block w-[300px] max-w-full', className)}>
      <Glyph
        icon={MagnifyingGlassIcon}
        size={17}
        className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-text-muted"
      />
      <input
        type="search"
        placeholder={label}
        {...props}
        aria-label={label}
        className={cx(box, edge(), 'ps-[38px]')}
      />
    </span>
  );
}

const mark =
  'grid size-[18px] shrink-0 appearance-none place-items-center border-[1.5px] border-control-border bg-surface disabled:border-line disabled:bg-surface-strong';

export function Checkbox({
  label,
  hint,
  hideLabel,
  ...props
}: {
  label: string;
  hint?: string;
  /** Only for a row in a table. */ hideLabel?: boolean;
} & ComponentProps<'input'>) {
  return (
    <label
      className={cx(
        'inline-flex w-max max-w-full cursor-pointer items-start gap-2.5',
        hideLabel ? 'p-2' : 'py-2',
      )}
    >
      <span className="relative mt-px grid">
        <input
          {...props}
          type="checkbox"
          className={cx(mark, 'peer rounded-tag checked:border-action checked:bg-action')}
        />
        <Glyph
          icon={CheckIcon}
          size={12}
          className="pointer-events-none absolute inset-0 m-auto text-on-action opacity-0 peer-checked:opacity-100"
        />
      </span>
      <span className={hideLabel ? 'sr-only' : ''}>
        {label}
        {hint && <span className="block text-small text-text-muted">{hint}</span>}
      </span>
    </label>
  );
}

export interface RadiosProps<T extends string> {
  label: string;
  options: { value: T; label: ReactNode; detail?: ReactNode }[];
  value: T;
  onChange: (value: T) => void;
  /** Puts the choices next to each other on a wide screen, to compare two of them. */
  beside?: boolean;
  /** Puts the details in a column next to the choices. For short ones, on a wide screen. */
  detailBeside?: boolean;
}

/** Two to five choices that need a word of explanation. */
export function Radios<T extends string>({
  label,
  options,
  value,
  onChange,
  beside,
  detailBeside,
}: RadiosProps<T>) {
  const name = useId();
  return (
    <fieldset className="w-full min-w-0">
      <legend className="mb-1.5 text-[13.5px] leading-[18px] font-semibold">{label}</legend>
      <div
        className={cx(
          'overflow-hidden rounded-[9px] border border-line',
          beside && 'sm:grid sm:grid-cols-2',
        )}
      >
        {options.map((option) => (
          <label
            key={option.value}
            className={cx(
              'flex cursor-pointer items-start gap-3 px-4 py-[11px] not-first:border-t not-first:border-line has-checked:bg-selected max-sm:py-3',
              beside && 'sm:not-first:border-s sm:not-first:border-t-0',
            )}
          >
            <input
              type="radio"
              name={name}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
              className={cx(
                mark,
                'mt-px rounded-full checked:border-[5.5px] checked:border-action',
              )}
            />
            <span className={cx('min-w-0 wrap-anywhere', detailBeside && 'sm:flex sm:gap-3')}>
              <span className={cx('font-semibold', detailBeside && 'sm:w-[110px] sm:shrink-0')}>
                <bdi>{option.label}</bdi>
              </span>
              {option.detail && <span className="block text-text-muted">{option.detail}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export interface SwitchProps {
  label: string;
  hint?: string;
  on: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
}

/** Turns something on or off at once, without a Save button. */
export function Switch({ label, hint, on, onChange, disabled }: SwitchProps) {
  const id = useId();
  return (
    <label
      className={cx(
        'flex w-full items-center gap-4 py-2',
        disabled ? 'text-disabled-text' : 'cursor-pointer',
      )}
    >
      <span className="grow">
        <span className="font-semibold">{label}</span>
        {hint && (
          <span id={id} className="block text-small text-text-muted">
            {hint}
          </span>
        )}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        aria-describedby={hint && id}
        disabled={disabled}
        onClick={() => onChange(!on)}
        // Two pixels larger than it looks, so it is easy enough to press.
        className="-m-px grid h-6 w-10 shrink-0 place-items-center rounded-[7px]"
      >
        <span
          className={cx(
            'relative h-[22px] w-[38px] rounded-[6px] transition-colors forced-colors:border',
            disabled ? 'bg-edge' : on ? 'bg-[#1d6a5c]' : 'bg-[#957886]',
          )}
        >
          <span
            className={cx(
              'absolute start-[3px] top-[3px] size-4 rounded-[3.5px] bg-white transition-transform forced-colors:bg-[CanvasText]',
              on && 'translate-x-4 rtl:-translate-x-4',
            )}
          />
        </span>
      </button>
    </label>
  );
}

export interface DateFieldProps extends FieldProps {
  /** As in `2027-01-14`, or empty. */
  value: string;
  onChange: (value: string) => void;
  /** The first day someone may choose, as in `2027-01-12`. */
  min?: string;
  /** For a day long ago, such as a birthdate: shows the year, and lets someone choose it at once. */
  anyYear?: boolean;
  /** Adds a button that empties the field. */
  canClear?: boolean;
  /** Only for examples and tests. */
  today?: string;
}

const isoDay = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const parseDay = (day: string) => new Date(`${day}T12:00:00`);
const addDays = (day: string, count: number) => {
  const date = parseDay(day);
  date.setDate(date.getDate() + count);
  return isoDay(date);
};

const small =
  'min-h-9 rounded-control border border-control-border bg-field px-2 font-semibold text-text max-sm:min-h-11';

export function DateField({
  label,
  hint,
  error,
  hideLabel,
  value,
  onChange,
  min = '',
  anyYear,
  canClear,
  today = isoDay(new Date()),
}: DateFieldProps) {
  const text = useText();
  const { language, locale, date, number } = useLanguage();
  // 1 is Monday, 7 is Sunday. Where a week starts depends on the country.
  const firstDay = new Intl.Locale(locale).getWeekInfo?.().firstDay ?? 1;
  const id = useId();
  const [focused, setFocused] = useState(value || today);
  /** While someone types it. */
  const [year, setYear] = useState<string>();
  const month = parseDay(`${focused.slice(0, 7)}-01`);
  const blanks = (month.getDay() - firstDay + 7) % 7;
  const length = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();

  function goTo(day: string) {
    // The day may be in another month, so show that month before moving to it.
    flushSync(() => setFocused(day));
    document.getElementById(`${id}-${day}`)?.focus();
  }

  function turn(months: number) {
    const date = new Date(month);
    date.setMonth(date.getMonth() + months);
    setFocused(isoDay(date));
  }

  /** The same day in another month or year, or the last one there is. */
  function show(year: number, month: number) {
    const last = new Date(year, month + 1, 0);
    last.setDate(Math.min(last.getDate(), parseDay(focused).getDate()));
    setFocused(isoDay(last));
  }

  function pressed(event: KeyboardEvent<HTMLElement>) {
    const months = { PageUp: -1, PageDown: 1 }[event.key];
    if (months) {
      event.preventDefault();
      // From 31 January to 28 February, not to 3 March.
      const last = new Date(month.getFullYear(), month.getMonth() + months + 1, 0);
      last.setDate(Math.min(last.getDate(), parseDay(focused).getDate()));
      return goTo(isoDay(last));
    }
    const forward = readsRightToLeft(event.currentTarget) ? -1 : 1;
    const step = { ArrowLeft: -forward, ArrowRight: forward, ArrowUp: -7, ArrowDown: 7 }[event.key];
    if (!step) {
      return;
    }
    event.preventDefault();
    goTo(addDays(focused, step));
  }

  return (
    <FieldFrame label={label} hint={hint} error={error} hideLabel={hideLabel}>
      {(field) => (
        <>
          <button
            type="button"
            {...opens(field)}
            popoverTarget={id}
            aria-haspopup="dialog"
            className={cx(
              box,
              edge(error),
              'grid max-w-64 grid-cols-[auto_1fr] content-center items-center gap-2 text-start',
            )}
          >
            <Glyph icon={CalendarBlankIcon} size={17} className="text-text-muted" />
            {/* Next to other fields, it is on the line of the text and not of the icon. */}
            <span
              id={`${field.id}-value`}
              className={cx('self-baseline', !value && 'text-text-muted')}
            >
              {value
                ? date(
                    `${value}T12:00:00`,
                    anyYear
                      ? { dateStyle: 'long' }
                      : { weekday: 'long', day: 'numeric', month: 'long' },
                  )
                : text.chooseDay}
            </span>
          </button>
          <Floating
            id={id}
            role="dialog"
            aria-label={label}
            className="w-80 max-w-[calc(100vw-16px)] p-4"
            onOpen={() => goTo(value || today)}
          >
            <div className="flex items-center">
              <IconButton
                mirror
                icon={CaretLeftIcon}
                label={text.monthBefore}
                onClick={() => turn(-1)}
              />
              {anyYear ? (
                <span className="flex grow justify-center gap-1.5">
                  <select
                    aria-label={text.month}
                    value={month.getMonth()}
                    onChange={({ target }) => show(month.getFullYear(), Number(target.value))}
                    className={cx(small, 'min-w-0')}
                  >
                    {Array.from({ length: 12 }, (_, index) => (
                      <option key={index} value={index}>
                        {date(new Date(2027, index, 1), { month: 'long' })}
                      </option>
                    ))}
                  </select>
                  <input
                    aria-label={text.year}
                    inputMode="numeric"
                    maxLength={4}
                    value={year ?? month.getFullYear()}
                    onChange={({ target }) => {
                      setYear(target.value);
                      const wanted = Number(target.value);
                      if (wanted >= 1000) {
                        show(wanted, month.getMonth());
                      }
                    }}
                    onBlur={() => setYear(undefined)}
                    className={cx(small, 'w-16')}
                  />
                </span>
              ) : (
                <span className="grow text-center text-[15px] font-semibold" aria-live="polite">
                  {date(month, { month: 'long', year: 'numeric' })}
                </span>
              )}
              <IconButton
                mirror
                icon={CaretRightIcon}
                label={text.nextMonth}
                onClick={() => turn(1)}
              />
            </div>
            <div className="mt-2 grid grid-cols-7 text-center" onKeyDown={pressed}>
              {/* 4 January 2027 is a Monday. */}
              {Array.from({ length: 7 }, (_, index) => (
                <span
                  key={`name-${index}`}
                  aria-hidden
                  className="h-[26px] text-small text-text-muted"
                >
                  {/* "Mo" in English, as in other languages, and not "Mon". */}
                  {date(new Date(2027, 0, 3 + firstDay + index), { weekday: 'short' }).slice(
                    0,
                    language === 'en' ? 2 : undefined,
                  )}
                </span>
              ))}
              {Array.from({ length: blanks }, (_, index) => (
                <span key={index} />
              ))}
              {Array.from({ length }, (_, index) => {
                const day = `${focused.slice(0, 7)}-${String(index + 1).padStart(2, '0')}`;
                return (
                  <button
                    key={day}
                    id={`${id}-${day}`}
                    type="button"
                    tabIndex={day === focused ? 0 : -1}
                    aria-pressed={day === value}
                    aria-label={
                      date(day, {
                        weekday: 'long',
                        day: 'numeric',
                        month: 'long',
                      }) + (day === today ? `, ${text.today}` : '')
                    }
                    aria-disabled={day < min || undefined}
                    onClick={() => {
                      if (day < min) {
                        return;
                      }
                      onChange(day);
                      document.getElementById(id)?.hidePopover();
                    }}
                    className={cx(
                      'relative h-9 rounded-control max-sm:h-10',
                      day === value
                        ? 'bg-action font-semibold text-on-action'
                        : day < min
                          ? 'cursor-default! text-disabled-text'
                          : 'hover:bg-surface-strong',
                      day === today && 'font-semibold',
                    )}
                  >
                    {number(index + 1)}
                    {day === today && (
                      <span className="absolute bottom-[3px] left-1/2 size-1.5 -translate-x-1/2 rounded-full bg-call" />
                    )}
                  </button>
                );
              })}
            </div>
            {canClear && value && (
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  document.getElementById(id)?.hidePopover();
                }}
                className="mt-2 min-h-9 w-full rounded-control font-semibold text-link hover:bg-surface-strong max-sm:min-h-11"
              >
                {text.clearDay}
              </button>
            )}
          </Floating>
        </>
      )}
    </FieldFrame>
  );
}

export interface FileFieldProps extends FieldProps {
  /** Such as `.csv,.xlsx`. */
  accept?: string;
  onFile: (file: File) => void;
  /** The chosen file. */
  fileName?: string;
  onRemove?: () => void;
  /** How much was sent, from 0 to 1. Until you take it away, the field takes no other file. */
  progress?: number;
}

/** Drop a file or choose one. */
export function FileField({
  label,
  hint,
  error,
  hideLabel,
  accept,
  onFile,
  fileName,
  onRemove,
  progress,
}: FileFieldProps) {
  const busy = progress !== undefined;
  const [over, setOver] = useState(false);
  const text = useText();
  const id = useRef<string>(undefined);
  const before = useRef(fileName);
  useEffect(() => {
    // The part you were in is gone, so go on in what came in its place.
    const lost = document.activeElement === document.body;
    if (before.current !== fileName && lost) {
      document.getElementById(id.current ?? '')?.focus();
    }
    before.current = fileName;
  }, [fileName]);
  return (
    <FieldFrame label={label} hint={hint} error={error} hideLabel={hideLabel}>
      {(field) => {
        id.current = field.id;
        return fileName ? (
          <span
            id={field.id}
            role="group"
            tabIndex={-1}
            aria-labelledby={`${field.id}-label`}
            aria-describedby={field['aria-describedby']}
            className={cx(box, edge(error), 'flex items-center gap-2 pe-0')}
          >
            <Glyph icon={CheckIcon} size={16} className="text-success" />
            <span className="grow truncate font-medium">
              <bdi>{fileName}</bdi>
            </span>
            {onRemove && (
              <IconButton icon={XIcon} label={text.remove(fileName)} onClick={onRemove} />
            )}
          </span>
        ) : (
          <span
            className={cx(
              'relative grid min-h-28 place-items-center rounded-card border-[1.5px] border-dashed p-4 text-center focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-action',
              over
                ? 'border-action bg-selected'
                : error
                  ? 'border-danger'
                  : 'border-control-border',
            )}
            onDragOver={() => setOver(true)}
            onDragLeave={() => setOver(false)}
            onDrop={() => setOver(false)}
          >
            {busy ? (
              <span className="flex w-full max-w-60 flex-col gap-2">
                <span role="status">{progress < 1 ? text.uploading : text.almostDone}</span>
                <span
                  role="progressbar"
                  aria-label={text.uploading}
                  aria-valuenow={Math.round(100 * progress)}
                  className="h-2.5 overflow-hidden rounded-[3px] bg-surface-strong forced-colors:border"
                >
                  <span
                    className="block h-full bg-link transition-[width] forced-colors:bg-[Highlight]"
                    style={{ width: `${100 * progress}%` }}
                  />
                </span>
              </span>
            ) : (
              <span>
                <Glyph icon={UploadSimpleIcon} size={22} className="mx-auto mb-1.5 text-link" />
                {text.dropFile} <b className="font-semibold text-link">{text.chooseFile}</b>
              </span>
            )}
            <input
              {...field}
              type="file"
              accept={accept}
              aria-disabled={busy || undefined}
              onClick={(event) => busy && event.preventDefault()}
              onDrop={(event) => busy && event.preventDefault()}
              onChange={({ target }) => {
                const file = target.files?.[0];
                if (file) {
                  onFile(file);
                }
                // Otherwise the same file does nothing when someone tries it again.
                target.value = '';
              }}
              className={cx(
                'absolute inset-0 size-full opacity-0',
                busy ? 'cursor-default' : 'cursor-pointer',
              )}
            />
          </span>
        );
      }}
    </FieldFrame>
  );
}

export function ColourField({
  label,
  hint,
  error,
  hideLabel,
  value,
  onChange,
}: FieldProps & { value: string; onChange: (value: string) => void }) {
  const text = useText();
  return (
    <FieldFrame label={label} hint={hint} error={error} hideLabel={hideLabel}>
      {(field) => (
        <span
          dir="ltr"
          className={cx(
            box,
            edge(error),
            'flex max-w-40 items-center gap-2.5 ps-1.5 has-[input:last-child:focus]:outline-2 has-[input:last-child:focus]:outline-offset-2 has-[input:last-child:focus]:outline-action',
          )}
        >
          <input
            type="color"
            aria-label={text.pickColour(label)}
            value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'}
            onChange={(event) => onChange(event.target.value)}
            className="size-7 shrink-0 cursor-pointer appearance-none rounded-tag border-0 bg-transparent p-0 [&::-moz-color-swatch]:rounded-tag [&::-moz-color-swatch]:border-0 [&::-webkit-color-swatch]:rounded-tag [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0"
          />
          <input
            {...field}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            className="w-full min-w-0 bg-transparent outline-none"
          />
        </span>
      )}
    </FieldFrame>
  );
}

export interface TagFieldProps extends FieldProps {
  values: string[];
  onChange: (values: string[]) => void;
  /** Shows the values as people, fully round. */
  people?: boolean;
  /** What was used before. Someone sees what fits while typing, and can still write a new one. */
  suggestions?: string[];
}

/** Several short words, or several people. Enter or a comma adds one. */
export function TagField({
  label,
  hint,
  error,
  hideLabel,
  values,
  onChange,
  people,
  suggestions = [],
}: TagFieldProps) {
  const [typed, setTyped] = useState('');
  const text = useText();
  const [news, setNews] = useState('');
  const list = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const frame = useRef<HTMLSpanElement>(null);
  const Chip = people ? PersonChip : undefined;

  const same = (one: string, other: string) => one.toLowerCase() === other.toLowerCase();
  const has = (value: string) => values.some((other) => same(other, value));
  const query = typed.trim().toLowerCase();
  const found = suggestions
    .filter((value) => !has(value) && value.toLowerCase().includes(query))
    .slice(0, 50);
  const shown = open && found.length > 0;
  const at = shown ? Math.min(active, found.length - 1) : -1;
  useActiveInView(at >= 0 ? optionId(list, at) : undefined);

  function add(wanted = typed) {
    const words = wanted.trim();
    const value = suggestions.find((known) => same(known, words)) ?? words;
    if (value && !has(value)) {
      onChange([...values, value]);
      setNews(text.added(value));
    }
    setTyped('');
    close();
  }

  function close() {
    setOpen(false);
    setActive(-1);
  }

  /** The keys while typing: Enter and the comma add a value, and Backspace removes the last one. */
  function pressed(event: KeyboardEvent) {
    const { key } = event;
    if (event.nativeEvent.isComposing) {
      return;
    }
    if (key === 'Enter' || key === ',') {
      event.preventDefault();
      add(key === 'Enter' ? found[at] : undefined);
    } else if (key === 'Backspace' && !typed && values.length) {
      onChange(values.slice(0, -1));
      setNews(text.removed(values.at(-1)!));
    } else if (key === 'Escape' && shown) {
      // Only the list closes, not the dialog it is in.
      event.preventDefault();
      close();
    } else if ((key === 'ArrowDown' || key === 'ArrowUp') && found.length) {
      event.preventDefault();
      const last = found.length - 1;
      setOpen(true);
      if (key === 'ArrowDown') {
        setActive(at === last ? 0 : at + 1);
      } else {
        setActive(at > 0 ? at - 1 : last);
      }
    }
  }

  return (
    <FieldFrame label={label} hint={hint} error={error} hideLabel={hideLabel}>
      {(field) => (
        <span
          ref={frame}
          className={cx(
            box,
            edge(error),
            'flex flex-wrap items-center gap-1.5 px-1.5 py-1 has-[input:focus]:outline-2 has-[input:focus]:outline-offset-2 has-[input:focus]:outline-action',
          )}
        >
          {values.map((value) => {
            const remove = () => {
              onChange(values.filter((other) => other !== value));
              setNews(text.removed(value));
              document.getElementById(field.id)?.focus();
            };
            return Chip ? (
              <Chip key={value} name={value} onRemove={remove} />
            ) : (
              <Tag key={value} onRemove={remove}>
                {value}
              </Tag>
            );
          })}
          <input
            {...field}
            {...(suggestions.length > 0 && {
              role: 'combobox',
              'aria-autocomplete': 'list',
              'aria-expanded': shown,
              'aria-controls': shown ? list : undefined,
              'aria-activedescendant': at >= 0 ? optionId(list, at) : undefined,
            })}
            autoComplete="off"
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value);
              setActive(-1);
              setOpen(event.target.value.trim() !== '');
            }}
            onBlur={() => add()}
            onKeyDown={pressed}
            className="h-7 min-w-24 grow bg-transparent px-1.5 outline-none"
          />
          {shown && (
            <Suggestions id={list} label={label} frame={frame}>
              <Options
                id={list}
                options={found.map((value) => ({ value, label: value }))}
                value=""
                active={at}
                onActive={setActive}
                onChoose={({ value }) => add(value)}
              />
            </Suggestions>
          )}
          {open && query && <FoundCount count={found.length} />}
          <span role="status" className="sr-only">
            {news}
          </span>
        </span>
      )}
    </FieldFrame>
  );
}

/** A list under a field, above everything else. The focus stays in the field. */
function Suggestions({
  id,
  label,
  frame,
  children,
}: {
  id: string;
  label: string;
  frame: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = list.current!;
    element.showPopover();
    const place = () => {
      const around = frame.current!.getBoundingClientRect();
      const below = around.bottom + 6;
      const { offsetHeight: height, style } = element;
      const fits = below + height <= innerHeight - 8 || around.top < height + 14;
      style.width = `${around.width}px`;
      style.left = `${around.left}px`;
      style.top = `${fits ? below : around.top - height - 6}px`;
    };
    place();
    const watcher = new ResizeObserver(place);
    watcher.observe(element);
    watcher.observe(frame.current!);
    addEventListener('scroll', place, true);
    addEventListener('resize', place);
    return () => {
      watcher.disconnect();
      removeEventListener('scroll', place, true);
      removeEventListener('resize', place);
    };
  }, [frame]);
  return (
    <div
      ref={list}
      id={id}
      popover="manual"
      role="listbox"
      aria-label={label}
      data-surface="white"
      onMouseDown={(event) => event.preventDefault()}
      className={cx(floating, 'fixed inset-auto max-h-64 overflow-y-auto p-1.5')}
    >
      {children}
    </div>
  );
}

const mergeLook =
  'inline-flex items-center gap-1 rounded-tag bg-[#fae1ea] px-1.5 font-semibold text-mulberry';

/** A part of an email that is filled in for each person, such as "First name". */
export function MergeField({
  children,
  icon,
  onClick,
}: {
  children: string;
  icon?: Icon;
  onClick?: () => void;
}) {
  const inside = (
    <>
      {icon && <Glyph icon={icon} size={13} />}
      {children}
    </>
  );
  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      className={cx(mergeLook, 'h-7 px-2.5 hover:bg-[#f5cddb]')}
    >
      {inside}
    </button>
  ) : (
    <span className={mergeLook}>{inside}</span>
  );
}
