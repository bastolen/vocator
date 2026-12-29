import { CaretDownIcon, WarningIcon } from '@phosphor-icons/react';
import { useId, useState, type KeyboardEvent, type PointerEvent } from 'react';

import { cx, Glyph } from './base.tsx';
import { box, edge, FieldFrame, opens, type FieldProps } from './field-frame.tsx';
import { Field } from './fields.tsx';
import { useLanguage, useText } from './language.tsx';
import { Floating } from './menus.tsx';
import { sure } from './sure.ts';

export interface ThemeColor {
  /** What is stored, such as `main`. */
  key: string;
  name: string;
  /** As in `#8e1b4f`. */
  value: string;
}

export interface ColorFieldProps extends FieldProps {
  /** The colours of the theme, which come first. */
  colors: ThemeColor[];
  /** The key of a theme colour, or a colour of your own as in `#1d6a5c`. Nothing chosen: leave it out. */
  value?: string;
  onChange: (value: string) => void;
  /** The colour that applies while nothing is chosen. Say in the `hint` where it comes from. */
  inherited?: string;
  /** What may go wrong with this colour, such as text that is hard to read. */
  warning?: string;
}

const isHex = (value: string) => /^#[0-9a-f]{6}$/i.test(value);

/** A colour out of the theme, or any other. */
export function ColorField({
  colors,
  value,
  onChange,
  inherited,
  warning,
  height,
  ...frame
}: ColorFieldProps) {
  const text = useText();
  const id = useId();
  const now = value ?? inherited;
  const ofTheme = colors.find(({ key }) => key === now);
  const custom = now !== undefined && isHex(now);
  const color = ofTheme?.value ?? (custom ? now : undefined);

  return (
    <FieldFrame {...frame} warning={warning}>
      {(field) => (
        <>
          <button
            type="button"
            {...opens(field)}
            popoverTarget={id}
            aria-haspopup="dialog"
            style={height && { minHeight: height, fontSize: 16 }}
            className={cx(
              box,
              edge(frame.error || frame.invalid),
              'flex items-center gap-2 ps-2 text-start',
            )}
          >
            <Swatch color={color} />
            <span id={`${field.id}-value`} className="flex min-w-0 grow items-baseline gap-2">
              <bdi className={cx('truncate', now === undefined && 'text-text-muted')}>
                {ofTheme?.name ?? now ?? text.noColor}
              </bdi>{' '}
              {custom && <span className="text-small text-text-muted">{text.custom}</span>}
            </span>
            <Glyph icon={CaretDownIcon} size={14} />
          </button>
          <Floating
            id={id}
            role="dialog"
            tabIndex={-1}
            aria-label={frame.label}
            onOpen={(panel) => panel.focus()}
            className="w-[280px] max-w-[calc(100vw-16px)] p-4"
          >
            <ColorChoices {...{ colors, value, onChange }} color={color} />
          </Floating>
        </>
      )}
    </FieldFrame>
  );
}

export interface ColorChoicesProps {
  /** The colours of the theme, which come first. */
  colors: ThemeColor[];
  /** The key of a theme colour, or a colour of your own. Nothing chosen: leave it out. */
  value?: string;
  onChange: (value: string) => void;
  /** The colour that applies now, as in `#8e1b4f`. Picking another one starts there. */
  color?: string;
  /**
   * What may go wrong with this colour, such as text that is hard to read. Give `false` while there
   * is nothing. That keeps its place free, so nothing moves while someone drags.
   */
  warning?: string | false;
}

/** What opens from a `ColorField`, for in a `Popover` of your own. */
export function ColorChoices({ colors, value, onChange, color, warning }: ColorChoicesProps) {
  const text = useText();
  const name = useId();
  return (
    <div>
      {colors.length > 0 && (
        <fieldset className="mb-4 grid grid-cols-2 gap-1">
          <legend className="mb-1.5 text-small font-semibold">{text.themeColors}</legend>
          {colors.map((option) => (
            <label
              key={option.key}
              className="relative flex min-h-9 cursor-pointer items-center gap-2 rounded-control px-1.5 py-1 text-small hover:bg-surface-strong has-checked:bg-selected has-checked:font-semibold has-checked:shadow-[inset_0_0_0_2px_var(--color-action)] has-focus-visible:outline-2 has-focus-visible:outline-offset-1 has-focus-visible:outline-action max-sm:min-h-11 forced-colors:has-checked:border-2 forced-colors:has-checked:border-[Highlight]"
            >
              <input
                type="radio"
                name={name}
                checked={value === option.key}
                onChange={() => onChange(option.key)}
                className="absolute inset-0 cursor-pointer opacity-0"
              />
              <Swatch color={option.value} />
              <bdi className="min-w-0 wrap-anywhere">{option.name}</bdi>
            </label>
          ))}
        </fieldset>
      )}
      <Picker color={color?.toLowerCase() ?? '#ffffff'} chosen={value} onPick={onChange} />
      <div aria-live="polite" className={warning === undefined ? undefined : 'mt-3 min-h-9'}>
        {warning && (
          <p className="flex items-start gap-1.5 text-small text-warning">
            <Glyph icon={WarningIcon} size={15} className="mt-px" />
            {warning}
          </p>
        )}
      </div>
    </div>
  );
}

/** Without a colour, it is crossed out. */
function Swatch({ color }: { color?: string }) {
  return (
    <span
      aria-hidden
      className="size-6 shrink-0 rounded-tag border border-control-border forced-color-adjust-none"
      style={{
        background:
          color ??
          'linear-gradient(to top right, #fff calc(50% - 1px), #b0360c calc(50% - 1px) calc(50% + 1px), #fff calc(50% + 1px))',
      }}
    />
  );
}

/** Hue 0 to 360, saturation and brightness 0 to 100. */
interface Hsv {
  h: number;
  s: number;
  v: number;
}

function toHex({ h, s, v }: Hsv) {
  const part = (from: number) => {
    const at = (from + h / 60) % 6;
    const light = (v / 100) * (1 - (s / 100) * Math.max(0, Math.min(at, 4 - at, 1)));
    return Math.round(light * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${part(5)}${part(3)}${part(1)}`;
}

/** A grey has no hue, so it keeps the one from before. */
function fromHex(hex: string, before = 0): Hsv {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255) as [
    number,
    number,
    number,
  ];
  const most = Math.max(r, g, b);
  const range = most - Math.min(r, g, b);
  const h = !range
    ? before / 60
    : most === r
      ? ((g - b) / range + 6) % 6
      : most === g
        ? (b - r) / range + 2
        : (r - g) / range + 4;
  return { h: h * 60, s: most && (100 * range) / most, v: 100 * most };
}

const within = (value: number) => Math.max(0, Math.min(100, value));

function Picker({
  color,
  chosen,
  onPick,
}: {
  color: string;
  /** What is stored now, which may be the name of the same colour. */
  chosen?: string;
  onPick: (hex: string) => void;
}) {
  const text = useText();
  const { number } = useLanguage();
  const id = useId();
  // The code alone forgets the hue of a grey, so the last place is kept while it still fits.
  const [kept, setKept] = useState(() => fromHex(color));
  const at = toHex(kept) === color ? kept : fromHex(color, kept.h);
  /** What someone types, until it is a whole code. */
  const [typed, setTyped] = useState<string>();
  const [wrong, setWrong] = useState(false);

  function pick(change: Partial<Hsv>) {
    const next = { ...at, ...change };
    const hex = toHex(next);
    setKept(next);
    setTyped(undefined);
    setWrong(false);
    if (hex !== color) {
      onPick(hex);
    }
  }

  function point(event: PointerEvent<HTMLElement>) {
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    pick({
      s: within((100 * (event.clientX - left)) / width),
      v: within(100 - (100 * (event.clientY - top)) / height),
    });
  }

  function arrows(event: KeyboardEvent) {
    const by = event.shiftKey ? 10 : 1;
    const change = {
      ArrowLeft: { s: within(at.s - by) },
      ArrowRight: { s: within(at.s + by) },
      ArrowDown: { v: within(at.v - by) },
      ArrowUp: { v: within(at.v + by) },
    }[event.key];
    if (!change) {
      return;
    }
    event.preventDefault();
    pick(change);
  }

  /** `short` also takes `#1d6`, which someone may still be typing. */
  function type(value: string, short: boolean) {
    const code = value.trim().replace(/^#?/, '#').toLowerCase();
    const hex = short && /^#[0-9a-f]{3}$/.test(code) ? code.replace(/[^#]/g, '$&$&') : code;
    const good = isHex(hex);
    if (good && hex !== chosen) {
      onPick(hex);
    }
    setTyped(good ? undefined : value);
    setWrong(short && !good);
  }

  const percent = (value: number) => number(value / 100, { style: 'percent' });
  return (
    <div role="group" aria-labelledby={`${id}-title`} className="flex flex-col gap-3">
      <p id={`${id}-title`} className="-mb-1.5 text-small font-semibold">
        {text.customColor}
      </p>
      <div
        dir="ltr"
        onPointerDown={(event) => {
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          sure(event.currentTarget.querySelector('input')).focus();
          point(event);
        }}
        onPointerMove={(event) =>
          event.currentTarget.hasPointerCapture(event.pointerId) && point(event)
        }
        className="relative h-32 shrink-0 cursor-crosshair touch-none rounded-control border border-control-border forced-color-adjust-none has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-action"
        style={{
          background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent), hsl(${at.h} 100% 50%)`,
        }}
      >
        {/* The keyboard needs only the first. The second is for a screen reader on a phone. */}
        <input
          type="range"
          aria-label={text.area}
          aria-valuetext={text.areaValue(percent(at.s), percent(at.v))}
          value={Math.round(at.s)}
          onChange={(event) => pick({ s: Number(event.target.value) })}
          onKeyDown={arrows}
          className="pointer-events-none absolute inset-0 size-full opacity-0"
        />
        <input
          type="range"
          tabIndex={-1}
          aria-label={text.brightness}
          aria-valuetext={percent(at.v)}
          value={Math.round(at.v)}
          onChange={(event) => pick({ v: Number(event.target.value) })}
          onKeyDown={arrows}
          className="pointer-events-none absolute inset-0 size-full opacity-0"
        />
        <span
          aria-hidden
          className="pointer-events-none absolute size-4 -translate-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_#2a0718,inset_0_0_0_1px_#2a0718]"
          style={{ left: `${at.s}%`, top: `${100 - at.v}%`, background: color }}
        />
      </div>
      <input
        type="range"
        dir="ltr"
        aria-label={text.hue}
        max={360}
        value={Math.round(at.h)}
        onChange={(event) => pick({ h: Number(event.target.value) })}
        className="slider w-full shrink-0 rounded-tag forced-color-adjust-none max-sm:h-11!"
        style={{
          background:
            'linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00) center / 100% 12px no-repeat',
        }}
      />
      <Field
        label={text.hexCode}
        dir="ltr"
        spellCheck={false}
        autoComplete="off"
        maxLength={20}
        error={wrong ? text.hexWrong : undefined}
        value={typed ?? color}
        onChange={(event) => type(event.target.value, false)}
        onBlur={() => typed !== undefined && type(typed, true)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') {
            return;
          }
          // It must not send the form around it.
          event.preventDefault();
          type(event.currentTarget.value, true);
        }}
      />
    </div>
  );
}
