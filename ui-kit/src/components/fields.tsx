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
} from '@phosphor-icons/react'
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { flushSync } from 'react-dom'
import { IconButton } from './actions.tsx'
import { cx, Glyph, type Icon } from './base.tsx'
import { Count, PersonChip, Tag } from './labels.tsx'
import { activeOption, Floating, FoundCount, useActiveInView } from './menus.tsx'
import { readsRightToLeft, useLanguage, useText } from './language.tsx'

/** What every field has. */
export interface FieldProps {
  label: string
  /** One line of help under the field. */
  hint?: ReactNode
  /** What is wrong and how to fix it. Replaces the hint. */
  error?: string
  /** Hides the label from view, for a field inside a sentence such as a `Rule`. It is still read aloud. */
  hideLabel?: boolean
}

export type Labelled<T> = FieldProps & Omit<T, keyof FieldProps>

export const box =
  'min-h-10 w-full rounded-control border bg-field px-3 text-body text-text placeholder:text-text-muted disabled:border-line disabled:bg-surface-strong disabled:text-disabled-text max-sm:min-h-11 max-sm:text-base'

export const edge = (error?: string) =>
  error ? 'border-danger shadow-[0_0_0_1px_var(--color-danger)]' : 'border-control-border'

/** Puts the label above a field and the help or the error below it. */
export function FieldFrame({
  label,
  hint,
  error,
  hideLabel,
  children,
}: FieldProps & {
  children: (field: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: true }) => ReactNode
}) {
  const id = useId()
  const note = error ?? hint
  return (
    <div className={cx('flex flex-col gap-1.5', hideLabel ? 'min-w-0' : 'w-full')}>
      <label
        id={`${id}-label`}
        htmlFor={id}
        className={hideLabel ? 'sr-only' : 'text-[13.5px] leading-[18px] font-semibold'}
      >
        {label}
      </label>
      {children({
        id,
        'aria-describedby': note ? `${id}-note` : undefined,
        'aria-invalid': error ? true : undefined,
      })}
      {/* A mistake is read aloud when it shows up. The hint is only read with the field. */}
      <div aria-live="polite" className="contents">
        {error && (
          <p id={`${id}-note`} className="flex items-start gap-1.5 text-small text-danger">
            <Glyph icon={WarningIcon} size={15} className="mt-px" />
            {error}
          </p>
        )}
      </div>
      {!error && hint && (
        <p id={`${id}-note`} className="text-small text-text-muted">
          {hint}
        </p>
      )}
    </div>
  )
}

/** For a field that is a button: its name is the label with the value, so both are read aloud. */
const opens = ({ id, 'aria-describedby': note }: { id: string; 'aria-describedby'?: string }) => ({
  id,
  'aria-describedby': note,
  'aria-labelledby': `${id}-label ${id}-value`,
})

/** One line of text. Also for email, web addresses and phone numbers: set `type`. */
export function Field({
  label,
  hint,
  error,
  hideLabel,
  before,
  after,
  className,
  ...props
}: Labelled<ComponentProps<'input'>> & {
  /** Fixed text in front, such as "https://". */
  before?: string
  /** Fixed text behind, such as "@ateliernoord.nl". */
  after?: string
}) {
  // Addresses and phone numbers read from left to right in every language.
  const leftToRight =
    ['email', 'url', 'tel'].includes(props.type ?? '') ||
    /[@/.]/.test(`${before ?? ''}${after ?? ''}`)
      ? 'ltr'
      : undefined
  return (
    <FieldFrame label={label} hint={hint} error={error} hideLabel={hideLabel}>
      {(field) =>
        before || after ? (
          <span
            dir={leftToRight}
            className={cx(
              box,
              edge(error),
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
            className={cx(
              box,
              edge(error),
              'rtl:text-right read-only:border-line read-only:bg-surface-tint',
              className,
            )}
          />
        )
      }
    </FieldFrame>
  )
}

/** Several lines of text. With `maxLength` it says how much room is left. */
export function TextArea({
  label,
  hint,
  error,
  hideLabel,
  className,
  rows = 4,
  onChange,
  ...props
}: Labelled<ComponentProps<'textarea'>>) {
  const [length, setLength] = useState(String(props.value ?? props.defaultValue ?? '').length)
  const left = props.maxLength && props.maxLength - length
  const text = useText()
  const { number } = useLanguage()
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
    >
      {(field) => (
        <textarea
          {...props}
          {...field}
          rows={rows}
          onChange={(event) => {
            setLength(event.target.value.length)
            onChange?.(event)
          }}
          className={cx(box, edge(error), 'block py-2.5', className)}
        />
      )}
    </FieldFrame>
  )
}

export function PasswordField({
  label,
  hint,
  error,
  hideLabel,
  ...props
}: Labelled<ComponentProps<'input'>>) {
  const [visible, setVisible] = useState(false)
  const text = useText()
  return (
    <FieldFrame label={label} hint={hint} error={error} hideLabel={hideLabel}>
      {(field) => (
        <span className="relative">
          <input
            {...props}
            {...field}
            type={visible ? 'text' : 'password'}
            className={cx(box, edge(error), 'pe-12')}
          />
          <IconButton
            icon={visible ? EyeSlashIcon : EyeIcon}
            label={visible ? text.hidePassword : text.showPassword}
            onClick={() => setVisible(!visible)}
            className="absolute! top-px end-px"
          />
        </span>
      )}
    </FieldFrame>
  )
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
  )
}

/** A short list to choose from. With more than seven choices, use ChoiceField. */
export function SelectField({
  label,
  hint,
  error,
  hideLabel,
  options,
  ...props
}: Labelled<ComponentProps<'select'>> & { options: { value: string; label: string }[] }) {
  return (
    <FieldFrame label={label} hint={hint} error={error} hideLabel={hideLabel}>
      {(field) => (
        <span className="relative">
          <select
            {...props}
            {...field}
            className={cx(
              box,
              edge(error),
              'field-sizing-content appearance-none pe-9 text-ellipsis',
            )}
          >
            {options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <Glyph
            icon={CaretDownIcon}
            size={14}
            className="pointer-events-none absolute top-1/2 end-3 -translate-y-1/2"
          />
        </span>
      )}
    </FieldFrame>
  )
}

const searchBar =
  'mb-1.5 flex h-[38px] items-center gap-2 border-b border-line px-3 focus-within:shadow-[inset_0_-2px_0_var(--color-action)]'

export interface ChoiceFieldProps extends FieldProps {
  options: { value: string; label: string; group?: string }[]
  value: string
  onChange: (value: string) => void
  placeholder?: string
}

/** A long list with a search field on top. */
export function ChoiceField({
  label,
  hint,
  error,
  hideLabel,
  options,
  value,
  onChange,
  placeholder,
}: ChoiceFieldProps) {
  const text = useText()
  const id = useId()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const search = useRef<HTMLInputElement>(null)
  const found = options.filter((option) =>
    option.label.toLowerCase().includes(query.trim().toLowerCase()),
  )
  const current = Math.min(active, found.length - 1)
  useActiveInView(found[current] && `${id}-${found[current].value}`)

  function choose(option: { value: string }) {
    onChange(option.value)
    document.getElementById(id)?.hidePopover()
  }

  function pressed(event: KeyboardEvent) {
    if (event.key === 'ArrowDown') setActive((current + 1) % found.length)
    else if (event.key === 'ArrowUp') setActive((current - 1 + found.length) % found.length)
    else if (event.key === 'Enter' && found[current]) choose(found[current])
    else return
    event.preventDefault()
  }

  return (
    <FieldFrame label={label} hint={hint} error={error} hideLabel={hideLabel}>
      {(field) => (
        <>
          <button
            type="button"
            {...opens(field)}
            popoverTarget={id}
            aria-haspopup="listbox"
            className={cx(box, edge(error), 'flex items-center gap-2 text-start')}
          >
            <span
              id={`${field.id}-value`}
              className={cx('grow truncate', !value && 'text-text-muted')}
            >
              {options.find((option) => option.value === value)?.label ??
                placeholder ??
                text.choose}
            </span>
            <Glyph icon={CaretDownIcon} size={14} />
          </button>
          <Floating
            id={id}
            className="w-[300px] p-1.5"
            onOpen={() => {
              setActive(
                Math.max(
                  0,
                  options.findIndex((option) => option.value === value),
                ),
              )
              search.current?.focus()
            }}
            onClose={() => setQuery('')}
          >
            <div className={searchBar}>
              <Glyph icon={MagnifyingGlassIcon} size={16} className="text-text-muted" />
              <input
                ref={search}
                role="combobox"
                aria-expanded
                aria-controls={`${id}-list`}
                aria-activedescendant={found[current] && `${id}-${found[current].value}`}
                aria-label={text.searchIn(label)}
                placeholder={text.search}
                value={query}
                onChange={(event) => {
                  setActive(0)
                  setQuery(event.target.value)
                }}
                onKeyDown={pressed}
                className="min-w-0 grow bg-transparent outline-none placeholder:text-text-muted"
              />
            </div>
            {query && <FoundCount count={found.length} />}
            <div
              id={`${id}-list`}
              role="listbox"
              aria-label={label}
              className="max-h-64 overflow-y-auto"
            >
              {found.length === 0 && (
                <p className="px-3 py-2 text-text-muted">{text.nothingFound}</p>
              )}
              {found.map((option, index) => (
                <div key={option.value}>
                  {option.group && option.group !== found[index - 1]?.group && (
                    <p className="px-3 pt-2 pb-1 text-small text-text-muted">{option.group}</p>
                  )}
                  <div
                    id={`${id}-${option.value}`}
                    role="option"
                    aria-selected={option.value === value}
                    onClick={() => choose(option)}
                    onPointerMove={() => setActive(index)}
                    className={cx(
                      'flex min-h-[38px] cursor-pointer items-center rounded-control px-3 font-medium max-sm:min-h-11',
                      index === current && activeOption,
                    )}
                  >
                    <span className="grow">{option.label}</span>
                    {option.value === value && (
                      <Glyph icon={CheckIcon} size={16} className="text-link" />
                    )}
                  </div>
                </div>
              ))}
            </div>
          </Floating>
        </>
      )}
    </FieldFrame>
  )
}

export interface ChoicesFieldProps extends FieldProps {
  options: { value: string; label: string; detail?: string }[]
  values: string[]
  onChange: (values: string[]) => void
  placeholder?: string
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
  const text = useText()
  const id = useId()
  const [query, setQuery] = useState('')
  const chosen = options.filter((option) => values.includes(option.value))
  const found = options.filter((option) =>
    option.label.toLowerCase().includes(query.trim().toLowerCase()),
  )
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
            <div className="max-h-64 overflow-y-auto px-3 pt-1 pb-2">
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
  )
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
        className="pointer-events-none absolute top-1/2 start-3 -translate-y-1/2 text-text-muted"
      />
      <input
        type="search"
        placeholder={label}
        {...props}
        aria-label={label}
        className={cx(box, edge(), 'ps-[38px]')}
      />
    </span>
  )
}

const mark =
  'grid size-[18px] shrink-0 appearance-none place-items-center border-[1.5px] border-control-border bg-surface disabled:border-line disabled:bg-surface-strong'

export function Checkbox({
  label,
  hint,
  hideLabel,
  ...props
}: {
  label: string
  hint?: string
  /** Only for a row in a table. */ hideLabel?: boolean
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
  )
}

export interface RadiosProps<T extends string> {
  label: string
  options: { value: T; label: string; detail?: string }[]
  value: T
  onChange: (value: T) => void
}

/** Two to five choices that need a word of explanation. */
export function Radios<T extends string>({ label, options, value, onChange }: RadiosProps<T>) {
  const name = useId()
  return (
    <fieldset className="w-full min-w-0">
      <legend className="mb-1.5 text-[13.5px] leading-[18px] font-semibold">{label}</legend>
      <div className="overflow-hidden rounded-[9px] border border-line">
        {options.map((option) => (
          <label
            key={option.value}
            className="flex cursor-pointer items-start gap-3 px-4 py-[11px] not-first:border-t not-first:border-line has-checked:bg-selected max-sm:py-3"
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
            <span>
              <span className="font-semibold">{option.label}</span>
              {option.detail && <span className="block text-text-muted">{option.detail}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export interface SwitchProps {
  label: string
  hint?: string
  on: boolean
  onChange: (on: boolean) => void
  disabled?: boolean
}

/** Turns something on or off at once, without a Save button. */
export function Switch({ label, hint, on, onChange, disabled }: SwitchProps) {
  const id = useId()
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
        className={cx(
          'relative h-6 w-10 shrink-0 rounded-[6px] shadow-[0_0_0_1px_var(--color-control-border)] transition-colors forced-colors:border',
          disabled ? 'bg-edge' : on ? 'bg-[#1d6a5c]' : 'bg-[#957886]',
        )}
      >
        <span
          className={cx(
            'absolute top-1 start-1 size-4 rounded-[3.5px] bg-white transition-transform forced-colors:bg-[CanvasText]',
            on && 'translate-x-4 rtl:-translate-x-4',
          )}
        />
      </button>
    </label>
  )
}

export interface DateFieldProps extends FieldProps {
  /** As in `2027-01-14`, or empty. */
  value: string
  onChange: (value: string) => void
  /** The first day someone may choose, as in `2027-01-12`. */
  min?: string
  /** Only for examples and tests. */
  today?: string
}

const isoDay = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
const parseDay = (day: string) => new Date(`${day}T12:00:00`)
const addDays = (day: string, count: number) => {
  const date = parseDay(day)
  date.setDate(date.getDate() + count)
  return isoDay(date)
}

export function DateField({
  label,
  hint,
  error,
  hideLabel,
  value,
  onChange,
  min = '',
  today = isoDay(new Date()),
}: DateFieldProps) {
  const text = useText()
  const { locale, date, number } = useLanguage()
  // 1 is Monday, 7 is Sunday. Where a week starts depends on the country.
  const firstDay = new Intl.Locale(locale).getWeekInfo?.().firstDay ?? 1
  const id = useId()
  const [focused, setFocused] = useState(value || today)
  const month = parseDay(`${focused.slice(0, 7)}-01`)
  const blanks = (month.getDay() - firstDay + 7) % 7
  const length = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()

  function goTo(day: string) {
    // The day may be in another month, so show that month before moving to it.
    flushSync(() => setFocused(day))
    document.getElementById(`${id}-${day}`)?.focus()
  }

  function turn(months: number) {
    const date = new Date(month)
    date.setMonth(date.getMonth() + months)
    setFocused(isoDay(date))
  }

  function pressed(event: KeyboardEvent<HTMLElement>) {
    const months = { PageUp: -1, PageDown: 1 }[event.key]
    if (months) {
      event.preventDefault()
      // From 31 January to 28 February, not to 3 March.
      const last = new Date(month.getFullYear(), month.getMonth() + months + 1, 0)
      last.setDate(Math.min(last.getDate(), parseDay(focused).getDate()))
      return goTo(isoDay(last))
    }
    const forward = readsRightToLeft(event.currentTarget) ? -1 : 1
    const step = { ArrowLeft: -forward, ArrowRight: forward, ArrowUp: -7, ArrowDown: 7 }[event.key]
    if (!step) return
    event.preventDefault()
    goTo(addDays(focused, step))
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
            className={cx(box, edge(error), 'flex max-w-64 items-center gap-2 text-start')}
          >
            <Glyph icon={CalendarBlankIcon} size={17} className="text-text-muted" />
            <span id={`${field.id}-value`} className={cx('grow', !value && 'text-text-muted')}>
              {value
                ? date(value, {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'long',
                  })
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
              <span className="grow text-center text-[15px] font-semibold" aria-live="polite">
                {date(month, { month: 'long', year: 'numeric' })}
              </span>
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
                  {date(new Date(2027, 0, 3 + firstDay + index), { weekday: 'short' })}
                </span>
              ))}
              {Array.from({ length: blanks }, (_, index) => (
                <span key={index} />
              ))}
              {Array.from({ length }, (_, index) => {
                const day = `${focused.slice(0, 7)}-${String(index + 1).padStart(2, '0')}`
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
                      if (day < min) return
                      onChange(day)
                      document.getElementById(id)?.hidePopover()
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
                )
              })}
            </div>
          </Floating>
        </>
      )}
    </FieldFrame>
  )
}

export interface FileFieldProps extends FieldProps {
  /** Such as `.csv,.xlsx`. */
  accept?: string
  onFile: (file: File) => void
  /** The chosen file. */
  fileName?: string
  onRemove?: () => void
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
}: FileFieldProps) {
  const [over, setOver] = useState(false)
  const text = useText()
  const id = useRef<string>(undefined)
  const before = useRef(fileName)
  useEffect(() => {
    // The part you were in is gone, so go on in what came in its place.
    const lost = document.activeElement === document.body
    if (before.current !== fileName && lost) document.getElementById(id.current ?? '')?.focus()
    before.current = fileName
  }, [fileName])
  return (
    <FieldFrame label={label} hint={hint} error={error} hideLabel={hideLabel}>
      {(field) => {
        id.current = field.id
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
            <span>
              <Glyph icon={UploadSimpleIcon} size={22} className="mx-auto mb-1.5 text-link" />
              {text.dropFile} <b className="font-semibold text-link">{text.chooseFile}</b>
            </span>
            <input
              {...field}
              type="file"
              accept={accept}
              onChange={(event) => event.target.files?.[0] && onFile(event.target.files[0])}
              className="absolute inset-0 size-full cursor-pointer opacity-0"
            />
          </span>
        )
      }}
    </FieldFrame>
  )
}

export function ColourField({
  label,
  hint,
  error,
  hideLabel,
  value,
  onChange,
}: FieldProps & { value: string; onChange: (value: string) => void }) {
  const text = useText()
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
  )
}

export interface TagFieldProps extends FieldProps {
  values: string[]
  onChange: (values: string[]) => void
  /** Shows the values as people, fully round. */
  people?: boolean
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
}: TagFieldProps) {
  const [typed, setTyped] = useState('')
  const text = useText()
  const [news, setNews] = useState('')
  const Chip = people ? PersonChip : undefined

  function add() {
    const value = typed.trim()
    if (value && !values.includes(value)) {
      onChange([...values, value])
      setNews(text.added(value))
    }
    setTyped('')
  }

  return (
    <FieldFrame label={label} hint={hint} error={error} hideLabel={hideLabel}>
      {(field) => (
        <span
          className={cx(
            box,
            edge(error),
            'flex flex-wrap items-center gap-1.5 px-1.5 py-1 has-[input:focus]:outline-2 has-[input:focus]:outline-offset-2 has-[input:focus]:outline-action',
          )}
        >
          {values.map((value) => {
            const remove = () => {
              onChange(values.filter((other) => other !== value))
              setNews(text.removed(value))
              document.getElementById(field.id)?.focus()
            }
            return Chip ? (
              <Chip key={value} name={value} onRemove={remove} />
            ) : (
              <Tag key={value} onRemove={remove}>
                {value}
              </Tag>
            )
          })}
          <input
            {...field}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            onBlur={add}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ',') {
                event.preventDefault()
                add()
              } else if (event.key === 'Backspace' && !typed && values.length) {
                onChange(values.slice(0, -1))
                setNews(text.removed(values.at(-1)!))
              }
            }}
            className="h-7 min-w-24 grow bg-transparent px-1.5 outline-none"
          />
          <span role="status" className="sr-only">
            {news}
          </span>
        </span>
      )}
    </FieldFrame>
  )
}

/** A part of an email that is filled in for each person, such as "First name". */
export function MergeField({
  children,
  icon,
  onClick,
}: {
  children: string
  icon?: Icon
  onClick?: () => void
}) {
  const look =
    'inline-flex items-center gap-1 rounded-tag bg-[#fae1ea] px-1.5 font-semibold text-mulberry'
  const inside = (
    <>
      {icon && <Glyph icon={icon} size={13} />}
      {children}
    </>
  )
  return onClick ? (
    <button type="button" onClick={onClick} className={cx(look, 'h-7 px-2.5 hover:bg-[#f5cddb]')}>
      {inside}
    </button>
  ) : (
    <span className={look}>{inside}</span>
  )
}
