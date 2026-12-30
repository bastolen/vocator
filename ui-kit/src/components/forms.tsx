import { CaretUpDownIcon, CheckIcon, WarningOctagonIcon, XIcon } from '@phosphor-icons/react';
import {
  useEffect,
  useId,
  useRef,
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
} from 'react';

import { Button, IconButton, KeepPlace } from './actions.tsx';
import { cx, Glyph, IconTile, type Icon } from './base.tsx';
import { box, edge, FieldFrame, type FieldProps, type Labelled } from './field-frame.tsx';
import { useLanguage, useText } from './language.tsx';
import { Menu } from './menus.tsx';

export interface FieldGroupProps {
  title: string;
  /** Says what these fields are for. */
  intro?: ReactNode;
  children: ReactNode;
}

/** Fields that belong together. On a wide screen the title stands next to them. */
export function FieldGroup({ title, intro, children }: FieldGroupProps) {
  const id = useId();
  return (
    <div
      role="group"
      aria-labelledby={id}
      className="grid grid-cols-[minmax(180px,1fr)_2fr] gap-x-10 gap-y-4 border-t border-line pt-6 first:border-0 first:pt-0 max-md:grid-cols-1"
    >
      <div>
        <h2 id={id} className="text-base font-semibold">
          {title}
        </h2>
        {intro && <p className="mt-0.5 text-text-muted">{intro}</p>}
      </div>
      <div className="flex max-w-lg min-w-0 flex-col gap-5">{children}</div>
    </div>
  );
}

export interface FormErrorsProps {
  /** Which fields are wrong. `field` is the `name` of the field. */
  errors: { field: string; text: string }[];
  /** For when the field is somewhere else, such as on another tab. Normally it gets the focus. */
  onGo?: (field: string) => void;
  /** Above an editor that fills the window: a long list scrolls, so the editor keeps its room. */
  compact?: boolean;
}

/** Puts the focus on the field with this `name` or `data-name`. */
export function goTo(field: string) {
  const name = CSS.escape(field);
  const element = document.querySelector<HTMLElement>(
    `:is([name="${name}"], [data-name="${name}"])`,
  );
  element?.focus();
  return Boolean(element);
}

/** Shows above a form what is wrong, after someone tried to save it. Each line goes to its field. */
export function FormErrors({ errors, onGo = goTo, compact }: FormErrorsProps) {
  const text = useText();
  const { number } = useLanguage();
  const panel = useRef<HTMLDivElement>(null);
  const count = errors.length;
  useEffect(() => {
    if (count) {
      panel.current?.focus();
    }
  }, [count]);
  if (!count) {
    return null;
  }
  return (
    <div
      ref={panel}
      tabIndex={-1}
      role="alert"
      className={cx(
        'flex w-full gap-3 rounded-card bg-danger-tint px-4 py-3.5 text-on-danger-tint',
        compact && 'relative sm:max-h-[max(6rem,20dvh)] sm:overflow-y-auto',
      )}
    >
      <Glyph icon={WarningOctagonIcon} size={19} />
      <div>
        <p className="font-semibold">{text.thingsToChange(count, number(count))}</p>
        <ul className="mt-0.5 -mb-0.5">
          {errors.map(({ field, text: problem }) => (
            <li key={field}>
              <button
                type="button"
                onClick={() => onGo(field)}
                className="block min-h-6 text-start underline underline-offset-3 outline-on-danger-tint max-sm:min-h-11"
              >
                {problem}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export interface SaveBarProps {
  /** Shows the bar. Set it as soon as something is different. */
  changed: boolean;
  busy?: boolean;
  onSave: () => void;
  onUndo: () => void;
  saveLabel?: string;
}

/** Stays at the bottom of a long form while there is something to save. */
export function SaveBar({ changed, busy, onSave, onUndo, saveLabel }: SaveBarProps) {
  const text = useText();
  return (
    <KeepPlace show={changed}>
      <div
        role="region"
        aria-label={text.changes}
        data-sticky
        className="sticky bottom-4 z-10 flex w-full flex-wrap items-center gap-2 rounded-card bg-float py-2.5 ps-4 pe-2.5 shadow-float motion-safe:animate-[rise_0.16s_ease-out] max-sm:ps-2.5 max-sm:[&>button]:grow max-sm:[&>span]:px-1.5"
      >
        <span role="status" className="grow font-medium max-sm:basis-full">
          {text.notSaved}
        </span>
        <Button type="button" kind="quiet" onClick={onUndo} disabled={busy}>
          {text.undoChanges}
        </Button>
        <Button type="button" onClick={onSave} busy={busy}>
          {busy ? text.saving : (saveLabel ?? text.saveChanges)}
        </Button>
      </div>
    </KeepPlace>
  );
}

export interface ChoiceCardsProps<T extends string> {
  label: string;
  options: { value: T; title: string; detail?: string; icon?: Icon; disabled?: boolean }[];
  value: T | undefined;
  onChange: (value: T) => void;
}

/** Two to six choices that each need a picture and a sentence. */
export function ChoiceCards<T extends string>({
  label,
  options,
  value,
  onChange,
}: ChoiceCardsProps<T>) {
  const name = useId();
  return (
    <fieldset className="w-full">
      <legend className="mb-2 text-[13.5px] leading-[18px] font-semibold">{label}</legend>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(200px,100%),1fr))] gap-3">
        {options.map((option) => (
          <label
            key={option.value}
            className={cx(
              'relative flex gap-3 rounded-card p-4 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-action sm:flex-col',
              option.disabled
                ? 'bg-surface-strong text-disabled-text'
                : option.value === value
                  ? 'cursor-pointer bg-selected shadow-[inset_0_0_0_2px_var(--color-action)]'
                  : 'cursor-pointer shadow-[inset_0_0_0_1px_var(--color-control-border)] hover:bg-surface-tint',
            )}
          >
            <input
              type="radio"
              name={name}
              checked={option.value === value}
              disabled={option.disabled}
              onChange={() => onChange(option.value)}
              className="sr-only"
            />
            {option.icon && <IconTile icon={option.icon} />}
            <span className="min-w-0 pe-5">
              <span className="block font-semibold">{option.title}</span>
              {option.detail && (
                <span className={cx('block text-small', !option.disabled && 'text-text-muted')}>
                  {option.detail}
                </span>
              )}
            </span>
            {option.value === value && (
              <span className="absolute end-3.5 top-3.5 grid size-5 place-items-center rounded-tag bg-action text-on-action">
                <Glyph icon={CheckIcon} size={12} />
              </span>
            )}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export interface PreviewCard<T extends string> {
  value: T;
  title: string;
  detail?: string;
  /** Fills the top of the card. Nothing in it can be used, and a screen reader skips it. */
  preview: ReactNode;
  /** One small button, such as an `IconButton` that deletes it. */
  action?: ReactNode;
}

export interface PreviewCardsProps<T extends string> {
  label: string;
  /** Choices that belong together. A group needs a title when there are more of them. */
  groups: { title?: string; options: PreviewCard<T>[] }[];
  value: T;
  onChange: (value: T) => void;
}

/** Things that people choose by how they look, such as templates. */
export function PreviewCards<T extends string>({
  label,
  groups,
  value,
  onChange,
}: PreviewCardsProps<T>) {
  const name = useId();
  return (
    <fieldset className="w-full min-w-0">
      <legend className="mb-2 text-[13.5px] leading-[18px] font-semibold">{label}</legend>
      <div className="flex flex-col gap-5">
        {groups.map(({ title, options }, index) => (
          <div
            // eslint-disable-next-line react/no-array-index-key -- Its place is what makes it this one.
            key={index}
            {...(title && { role: 'group', 'aria-labelledby': `${name}-${index}` })}
            className="flex flex-col gap-2"
          >
            {title && (
              <p id={`${name}-${index}`} className="text-small wrap-anywhere text-text-muted">
                <bdi>{title}</bdi>
              </p>
            )}
            <div className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-3 max-sm:grid-cols-2">
              {options.map((option) => (
                <CardWithPreview
                  key={option.value}
                  {...option}
                  name={name}
                  chosen={option.value === value}
                  onChoose={() => onChange(option.value)}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </fieldset>
  );
}

function CardWithPreview<T extends string>({
  title,
  detail,
  preview,
  action,
  name,
  chosen,
  onChoose,
}: PreviewCard<T> & { name: string; chosen: boolean; onChoose: () => void }) {
  return (
    <div className="relative min-w-0">
      <label
        className={cx(
          'relative flex h-full cursor-pointer flex-col overflow-hidden rounded-card has-focus-visible:outline-2 has-focus-visible:outline-offset-4 has-focus-visible:outline-action',
          chosen
            ? 'bg-selected shadow-[0_0_0_2px_var(--color-action)]'
            : 'shadow-[0_0_0_1px_var(--color-control-border)] hover:bg-surface-tint',
        )}
      >
        <input type="radio" name={name} checked={chosen} onChange={onChoose} className="sr-only" />
        <span
          inert
          className="relative grid aspect-4/3 w-full place-items-center overflow-hidden border-b border-line bg-surface-tint"
        >
          {preview}
        </span>
        <span className={cx('p-3', Boolean(action) && 'pe-12')}>
          <span className="block font-semibold wrap-anywhere">
            <bdi>{title}</bdi>
          </span>
          {detail && (
            <span className="block text-small wrap-anywhere text-text-muted">{detail}</span>
          )}
        </span>
        {chosen && (
          <span className="absolute end-2 top-2 grid size-5 place-items-center rounded-tag bg-action text-on-action">
            <Glyph icon={CheckIcon} size={12} />
          </span>
        )}
      </label>
      {action && <span className="absolute end-1.5 bottom-1.5">{action}</span>}
    </div>
  );
}

export interface SliderFieldProps extends FieldProps {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  /** Turns the number into words, such as `(n) => n + '%'`. */
  format?: (value: number) => string;
  disabled?: boolean;
}

/** Picks a number where about right is good enough. */
export function SliderField({
  label,
  hint,
  error,
  value,
  onChange,
  min = 0,
  max = 100,
  step = 1,
  format = String,
  disabled,
}: SliderFieldProps) {
  const part = (100 * (value - min)) / (max - min);
  return (
    <FieldFrame label={label} hint={hint} error={error}>
      {(field) => (
        <span className="flex items-center gap-4">
          <input
            {...field}
            type="range"
            min={min}
            max={max}
            step={step}
            value={value}
            disabled={disabled}
            aria-valuetext={format(value)}
            onChange={(event) => onChange(Number(event.target.value))}
            className="slider min-w-0 grow"
            style={{ '--part': `${part}%` } as CSSProperties}
          />
          <output
            className={cx('min-w-12 text-end font-semibold', disabled && 'text-disabled-text')}
          >
            {format(value)}
          </output>
        </span>
      )}
    </FieldFrame>
  );
}

/** A time of day, as in `09:00`. */
export function TimeField({
  label,
  hint,
  error,
  hideLabel,
  className,
  ...props
}: Labelled<ComponentProps<'input'>>) {
  return (
    <FieldFrame label={label} hint={hint} error={error} hideLabel={hideLabel}>
      {(field) => (
        <input
          {...props}
          {...field}
          type="time"
          className={cx(
            box,
            edge(error),
            'max-w-32 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-action',
            className,
          )}
        />
      )}
    </FieldFrame>
  );
}

export interface RuleProps {
  icon: Icon;
  /** What the rule is about, such as "the rule about the city". Also for the button that removes it. */
  label: string;
  /** Words and fields that read as a sentence. Give the fields `hideLabel`. */
  children: ReactNode;
  /** A second line, for a rule that says more, such as how many and when. */
  more?: ReactNode;
  onRemove: () => void;
}

/** One rule in a filter or a segment, written as a sentence. */
export function Rule({ icon, label, children, more, onRemove }: RuleProps) {
  const text = useText();
  return (
    <div role="group" aria-label={label} className="flex items-start gap-2 py-1.5">
      <IconTile icon={icon} />
      {/* On one line of text, so a message under one of the fields does not move the others. */}
      <div className="flex min-w-0 grow flex-col gap-2">
        <div className="flex min-h-[38px] flex-wrap content-center items-baseline gap-2">
          {children}
        </div>
        {more && <div className="flex flex-wrap items-baseline gap-2">{more}</div>}
      </div>
      <IconButton icon={XIcon} label={text.remove(label)} onClick={onRemove} />
    </div>
  );
}

/** Rules that belong together. Put one inside another for "this, or that and that". */
export function RuleGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      role="group"
      aria-label={label}
      data-rules
      className="rounded-card bg-surface-tint px-4 py-2.5 max-sm:px-3 [[data-rules]_&]:bg-surface [[data-rules]_&]:shadow-[0_0_0_1px_var(--color-edge)]"
    >
      {children}
    </div>
  );
}

export type Join = 'and' | 'or' | 'and not';

/** The word between two rules or groups. Press it to change it. */
export function RuleJoin({
  value,
  onChange,
  options = ['and', 'or', 'and not'],
}: {
  value: Join;
  onChange: (value: Join) => void;
  options?: Join[];
}) {
  const text = useText();
  return (
    <div className="py-0.5 ps-2">
      <Menu
        trigger={(open) => (
          <button
            type="button"
            {...open}
            aria-label={text.changeJoin(text.joins[value])}
            className="inline-flex h-8 items-center gap-1 rounded-control px-2 font-medium text-link hover:bg-quiet-hover max-sm:h-11"
          >
            {text.joins[value]}
            <Glyph icon={CaretUpDownIcon} size={14} />
          </button>
        )}
        items={options.map((option) => ({
          label: text.joins[option],
          onSelect: () => onChange(option),
        }))}
      />
    </div>
  );
}
