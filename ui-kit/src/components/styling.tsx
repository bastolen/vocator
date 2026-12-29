import { DotsThreeVerticalIcon, LinkBreakIcon, LinkIcon } from '@phosphor-icons/react';
import { useId, useState, type ReactNode } from 'react';

import { IconButton, TipText } from './actions.tsx';
import { cx } from './base.tsx';
import { ColorField, type ThemeColor } from './color.tsx';
import { box, edge, FieldFrame, type FieldProps } from './field-frame.tsx';
import { useLanguage, useText } from './language.tsx';
import { Menu } from './menus.tsx';
import { SelectField } from './select.tsx';

type GroupProps = Omit<FieldProps, 'height'>;

/** A whole number of pixels, for the fields below. Empty means nothing chosen. */
function Pixels({
  label,
  hideLabel,
  strong,
  value,
  placeholder,
  min = 0,
  max,
  invalid,
  onChange,
}: {
  label: string;
  hideLabel?: boolean;
  /** The label looks like the one of other fields, for between them. */
  strong?: boolean;
  value?: number;
  /** What applies while it is empty. */
  placeholder?: number;
  min?: number;
  max: number;
  invalid?: boolean;
  onChange: (value?: number) => void;
}) {
  const id = useId();
  /** What someone types while it is not a good value yet, such as the 1 of 16. */
  const [typed, setTyped] = useState<string>();
  const fit = (number: number) => Math.max(min, Math.min(max, Math.round(number)));

  function type(raw: string) {
    const good = raw !== '' && fit(Number(raw)) === Math.round(Number(raw));
    setTyped(good ? undefined : raw);
    if (good) {
      onChange(fit(Number(raw)));
    } else if (!raw) {
      onChange(undefined);
    }
  }

  return (
    <span className={cx('flex min-w-0 flex-col', strong ? 'gap-1.5' : 'gap-1')}>
      <label
        id={`${id}-label`}
        htmlFor={id}
        className={
          hideLabel
            ? 'sr-only'
            : strong
              ? 'text-[13.5px] leading-[18px] font-semibold'
              : 'text-small text-text-muted'
        }
      >
        {label}
      </label>
      <span
        className={cx(
          box,
          edge(invalid),
          'flex items-center gap-1 px-2.5! focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-action',
        )}
      >
        <input
          id={id}
          type="number"
          aria-labelledby={`${id}-label ${id}-unit`}
          aria-invalid={invalid || undefined}
          min={min}
          max={max}
          placeholder={placeholder?.toString()}
          value={typed ?? value ?? ''}
          onChange={(event) => !event.target.validity.badInput && type(event.target.value)}
          onBlur={() => {
            if (typed) {
              onChange(fit(Number(typed)));
            }
            setTyped(undefined);
          }}
          onKeyDown={(event) => {
            const by = { ArrowUp: 1, ArrowDown: -1 }[event.key];
            if (!by || event.currentTarget.value || placeholder === undefined) {
              return;
            }
            // Goes on from the value that applies, not from the lowest one.
            event.preventDefault();
            type(String(fit(placeholder + by)));
          }}
          className="w-full min-w-0 appearance-none bg-transparent outline-none placeholder:text-text-muted [&::-webkit-inner-spin-button]:appearance-none"
        />
        <span id={`${id}-unit`} className="text-small text-text-muted">
          px
        </span>
      </span>
    </span>
  );
}

const steps = ['s', 'm', 'l', 'xl'] as const;

/** A size of the theme, or a number of your own in px. */
export type Size = (typeof steps)[number] | number;

export interface SizeFieldProps extends GroupProps {
  /** What the sizes of the theme are, in px. */
  sizes: Record<(typeof steps)[number], number>;
  value?: Size;
  /** Without a value, someone took their choice back. */
  onChange: (value?: Size) => void;
  /** The size that applies while nothing is chosen. Say in the `hint` where it comes from. */
  inherited?: Size;
  min?: number;
  max?: number;
}

export function SizeField({
  sizes,
  value,
  onChange,
  inherited,
  min = 8,
  max = 96,
  ...frame
}: SizeFieldProps) {
  const text = useText();
  const { number } = useLanguage();
  const now = value ?? inherited;
  return (
    <FieldFrame group {...frame}>
      {() => (
        <span className="flex flex-wrap items-center gap-2">
          <span className="flex rounded-[9px] bg-surface-strong p-[3px]">
            {steps.map((step) => {
              const on = step === value;
              const pixels = `${number(sizes[step])} px`;
              return (
                <button
                  key={step}
                  type="button"
                  aria-pressed={on}
                  aria-label={`${step.toUpperCase()}, ${pixels}`}
                  onClick={() => onChange(on ? undefined : step)}
                  className={cx(
                    'group/tip relative grid h-8 min-w-[30px] place-items-center rounded-[7px] max-sm:h-11 max-sm:min-w-11',
                    on
                      ? 'bg-[light-dark(#fff,#fbefec)] font-semibold text-ink shadow-[0_0_0_1px_var(--color-control-border)] forced-colors:border'
                      : 'font-medium hover:bg-quiet-pressed',
                  )}
                >
                  {step.toUpperCase()}
                  <TipText>{pixels}</TipText>
                </button>
              );
            })}
          </span>
          <span className="min-w-[68px] flex-1 max-sm:max-w-28">
            <Pixels
              hideLabel
              label={text.customSize}
              value={typeof value === 'number' ? value : undefined}
              placeholder={typeof now === 'string' ? sizes[now] : now}
              min={min}
              max={max}
              invalid={Boolean(frame.error || frame.invalid)}
              onChange={onChange}
            />
          </span>
        </span>
      )}
    </FieldFrame>
  );
}

/** In px. What nobody chose is left out. */
export interface Sides {
  top?: number;
  end?: number;
  bottom?: number;
  start?: number;
}

export interface SidesFieldProps extends GroupProps {
  value?: Sides;
  /** Without a value, all four are empty. */
  onChange: (value?: Sides) => void;
  /** The sides that apply while nothing is chosen. */
  inherited?: Sides;
  max?: number;
  /** How the thing that you style reads, when that is not how the screen reads. */
  direction?: 'ltr' | 'rtl';
}

/** The space on four sides. They change together until someone unlinks them. */
export function SidesField({
  value = {},
  onChange,
  inherited = {},
  max = 200,
  direction,
  ...frame
}: SidesFieldProps) {
  const text = useText();
  const screen = useLanguage().direction;
  const [apart, setApart] = useState(false);
  const same = [value.end, value.bottom, value.start].every((side) => side === value.top);
  const linked = same && !apart;

  // Left always stands on the left, whatever the screen and the email read.
  const left = (direction ?? screen) === 'rtl' ? 'end' : 'start';
  const right = left === 'end' ? 'start' : 'end';
  const across = [
    { side: left, name: text.sides.left },
    { side: right, name: text.sides.right },
  ] as const;
  const fields = [
    { side: 'top', name: text.sides.top },
    { side: 'bottom', name: text.sides.bottom },
    ...(screen === 'rtl' ? across.toReversed() : across),
  ] as const;

  function set(change: Sides) {
    const next = Object.entries({ ...value, ...change }).filter(([, side]) => side !== undefined);
    onChange(next.length ? Object.fromEntries(next) : undefined);
  }
  const all = (side?: number) => set({ top: side, end: side, bottom: side, start: side });

  return (
    <FieldFrame
      group
      {...frame}
      aside={
        <IconButton
          icon={linked ? LinkIcon : LinkBreakIcon}
          label={text.sameSides}
          aria-pressed={linked}
          onClick={() => {
            setApart(linked);
            if (!same) {
              all(fields.map(({ side }) => value[side]).find((side) => side !== undefined));
            }
          }}
          className={cx('sm:size-7!', linked && 'bg-surface-strong text-link')}
        />
      }
    >
      {() => (
        <span className="grid grid-cols-2 gap-2">
          {fields.map(({ side, name }) => (
            <Pixels
              key={side}
              label={name}
              value={value[side]}
              placeholder={inherited[side]}
              max={max}
              invalid={Boolean(frame.error || frame.invalid)}
              onChange={(pixels) => (linked ? all(pixels) : set({ [side]: pixels }))}
            />
          ))}
        </span>
      )}
    </FieldFrame>
  );
}

const lineStyles = ['solid', 'dashed', 'dotted'] as const;

export interface Border {
  /** In px. */
  width: number;
  style: (typeof lineStyles)[number];
  /** As in a `ColorField`. */
  color: string;
}

export interface BorderFieldProps extends GroupProps {
  colors: ThemeColor[];
  value?: Border;
  onChange: (value: Border) => void;
  /** The border that applies while nothing is chosen. */
  inherited?: Border;
  max?: number;
}

export function BorderField({
  colors,
  value,
  onChange,
  inherited,
  max = 8,
  ...frame
}: BorderFieldProps) {
  const text = useText();
  const now = value ??
    inherited ?? { width: 0, style: 'solid', color: colors[0]?.key ?? '#000000' };
  // Someone who picks a style or a colour wants to see it.
  const look = (change: Partial<Border>) => onChange({ ...now, width: now.width || 1, ...change });
  return (
    <FieldFrame group {...frame}>
      {() => (
        <span className="flex flex-col gap-2">
          <span className="grid grid-cols-[72px_minmax(0,1fr)] gap-2">
            <Pixels
              strong
              label={text.width}
              value={value?.width}
              placeholder={now.width}
              max={max}
              invalid={Boolean(frame.error || frame.invalid)}
              onChange={(width = 0) => onChange({ ...now, width })}
            />
            <SelectField
              label={text.lineStyle}
              options={lineStyles.map((style) => ({ value: style, label: text.lineStyles[style] }))}
              value={now.style}
              onChange={(style) => look({ style: style as Border['style'] })}
            />
          </span>
          <ColorField
            label={text.color}
            colors={colors}
            value={value?.color}
            inherited={now.color}
            onChange={(color) => look({ color })}
          />
        </span>
      )}
    </FieldFrame>
  );
}

export interface GroupOption {
  key: string;
  /** The same words as the label of its field. */
  label: string;
  /** Always visible. Without it, someone adds the option from the menu. */
  first?: boolean;
  /** Whether it has a value of its own, which "Reset" takes away. */
  used: boolean;
  onReset: () => void;
  /** The field itself. */
  children: ReactNode;
}

export interface OptionGroupProps {
  title: string;
  options: GroupOption[];
  /** Resets everything in one change. Without it, `onReset` of every option that is used runs. */
  onResetAll?: () => void;
  /** One level below the heading above it. */
  heading?: 'h2' | 'h3' | 'h4';
}

/** Options that belong together. The ones that few people need wait in the menu of its heading. */
export function OptionGroup({
  title,
  options,
  onResetAll,
  heading: Heading = 'h3',
}: OptionGroupProps) {
  const text = useText();
  const id = useId();
  const [news, setNews] = useState('');
  // An option that was used stays, also when someone empties its field to type something else.
  const [added, setAdded] = useState<string[]>([]);
  const late = options.filter(({ key, used }) => used && !added.includes(key));
  if (late.length) {
    setAdded([...added, ...late.map(({ key }) => key)]);
  }

  const shows = ({ key, first, used }: GroupOption) => first || used || added.includes(key);
  function reset(option: GroupOption) {
    if (option.used) {
      option.onReset();
    }
    setAdded(added.filter((key) => key !== option.key));
  }
  function resetAll() {
    const used = options.filter((option) => option.used);
    if (onResetAll) {
      onResetAll();
    } else {
      used.forEach((option) => option.onReset());
    }
    setAdded([]);
    setNews(text.wasReset(title));
  }

  const more = options.filter((option) => !option.first);
  const used = options.filter((option) => option.used);
  return (
    <div role="group" aria-labelledby={id} className="flex flex-col gap-4">
      <div className="-my-1.5 flex items-center justify-between gap-2">
        <Heading id={id} className="font-semibold">
          {title}
        </Heading>
        <Menu
          align="end"
          items={[
            ...more.map((option) => ({
              label: option.label,
              several: true,
              checked: shows(option),
              onSelect: () => {
                setNews('');
                if (shows(option)) {
                  return reset(option);
                }
                setAdded([...added, option.key]);
              },
            })),
            ...(more.length ? (['divider'] as const) : []),
            ...used.map((option) => ({
              label: text.reset(option.label),
              onSelect: () => {
                reset(option);
                setNews(text.wasReset(option.label));
              },
            })),
            { label: text.resetAll, onSelect: resetAll },
          ]}
          trigger={(open) => (
            <IconButton {...open} icon={DotsThreeVerticalIcon} label={text.optionsOf(title)} />
          )}
        />
      </div>
      {options.filter(shows).map(({ key, children }) => (
        <div key={key}>{children}</div>
      ))}
      <span role="status" className="sr-only">
        {news}
      </span>
    </div>
  );
}
