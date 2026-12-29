import {
  AlignBottomIcon,
  AlignCenterVerticalIcon,
  AlignTopIcon,
  TextAlignCenterIcon,
  TextAlignLeftIcon,
  TextAlignRightIcon,
} from '@phosphor-icons/react';
import { useState, type ReactNode } from 'react';

import {
  BorderField,
  CodeField,
  ColorField,
  More,
  NumberField,
  OptionGroup,
  Segmented,
  SelectField,
  SidesField,
  SizeField,
  Stack,
  Switch,
  TagField,
  useLanguage,
  useWords,
  type GroupOption,
} from '@vocator/ui-kit';

import type { Block, EmailStyle, HeadingLevel } from '../../../server/src/email-content.ts';
import { findCssMistake } from '../../../server/src/email-css.ts';
import {
  backgroundIn,
  contrast,
  originOf,
  resolve,
  resolveEmail,
  standardFonts,
  type Final,
  type Group,
  type Style,
  type Styled,
} from '../../../server/src/email-style.ts';
import { sure } from '../sure.ts';
import { useEditorWords, useInPage } from './in-page.ts';
import { mergeStyle, type Look } from './look.ts';
import { styleWords } from './style-words.ts';

type Key = Exclude<keyof Style, 'classes' | 'css'>;
type Title = 'color' | 'typography' | 'spacing' | 'border' | 'layout';
/** Where an option is: always there, in the menu with three dots, or under Advanced. */
type Where = 'first' | 'menu' | 'advanced';
type Options = Partial<Record<Title, Partial<Record<Key, Where>>>>;

const rare = { underline: 'advanced', letterSpacing: 'advanced', uppercase: 'advanced' } as const;
const words: Options = {
  color: { color: 'first', background: 'first', linkColor: 'menu' },
  typography: {
    ...{ fontSize: 'first', align: 'first', font: 'menu', bold: 'menu', italic: 'menu' },
    ...{ lineHeight: 'menu', ...rare },
  },
  spacing: { padding: 'menu' },
};
/** What everything inside a group takes over. */
const passes: Options = {
  color: { background: 'first', color: 'first', linkColor: 'menu' },
  typography: { font: 'menu', fontSize: 'menu', lineHeight: 'menu', align: 'menu' },
};

const pictureOptions: Options = {
  layout: { align: 'first', width: 'first' },
  border: { borderRadius: 'first', border: 'menu' },
  spacing: { padding: 'menu' },
  color: { background: 'menu' },
};

/** The options of each kind of block. A kind that is not in here has none. */
const optionsOf: Record<string, Options> = {
  text: words,
  quote: words,
  list: { ...words, typography: { ...words.typography, align: undefined } },
  heading: {
    ...words,
    color: { color: 'first', background: 'menu' },
    typography: { ...words.typography, fontSize: 'menu' },
  },
  button: {
    color: { color: 'first', background: 'first', containerBackground: 'advanced' },
    layout: { align: 'first', width: 'first', height: 'advanced' },
    typography: {
      ...{ font: 'menu', fontSize: 'menu', bold: 'menu', italic: 'advanced' },
      ...{ lineHeight: 'advanced', ...rare },
    },
    spacing: { innerPadding: 'menu', padding: 'advanced' },
    border: { border: 'menu', borderRadius: 'menu' },
  },
  line: {
    border: { border: 'first' },
    layout: { width: 'menu', align: 'menu' },
    spacing: { padding: 'menu' },
    color: { background: 'advanced' },
  },
  image: pictureOptions,
  video: pictureOptions,
  gallery: {
    layout: { gap: 'first' },
    border: { borderRadius: 'first' },
    spacing: { padding: 'menu' },
    color: { background: 'menu', color: 'advanced' },
  },
  // Its background is the colour over its picture, which is in its own settings.
  cover: {
    color: { color: 'first', linkColor: 'menu' },
    layout: { height: 'first' },
    typography: { ...passes.typography, align: 'first' },
    spacing: { padding: 'menu' },
    border: { border: 'menu', borderRadius: 'menu' },
  },
  // Its border and its inner padding are those of every cell.
  table: {
    ...words,
    border: { border: 'first' },
    spacing: { innerPadding: 'menu', padding: 'menu' },
  },
  details: words,
  plugin: words,
  preformatted: { ...words, color: { color: 'first', background: 'first' } },
  // Its background is the circle of every icon.
  social: {
    layout: { align: 'first' },
    color: { background: 'first', color: 'menu', containerBackground: 'advanced' },
    typography: { font: 'menu', fontSize: 'menu', bold: 'menu', lineHeight: 'advanced', ...rare },
    spacing: { padding: 'menu' },
  },
  menu: {
    ...words,
    layout: { align: 'first' },
    typography: { ...words.typography, align: undefined },
  },
  // The form has a theme of its own.
  form: { color: { background: 'menu' }, spacing: { padding: 'menu' } },
  spacer: { color: { background: 'menu' }, border: { border: 'advanced' } },
  columns: {
    layout: { verticalAlign: 'first', gap: 'first', reverse: 'advanced' },
    ...passes,
    spacing: { padding: 'menu' },
    border: { border: 'menu', borderRadius: 'menu' },
  },
  column: {
    ...passes,
    spacing: { padding: 'menu' },
    border: { border: 'menu', borderRadius: 'menu' },
  },
  section: {
    ...passes,
    spacing: { padding: 'first' },
    border: { border: 'menu', borderRadius: 'menu' },
  },
};

/** A group on a page can have a background that is as wide as the screen. */
const groupInPage: Options = { ...optionsOf.section, layout: { width: 'first' } };

const titles: Title[] = ['color', 'layout', 'typography', 'spacing', 'border'];

/** The colours of a theme, in the language of the screen. */
export function useThemeColors(look: Look) {
  const { language } = useLanguage();
  return look.colors.map(({ key, name, names, value }) => ({
    ...{ key, value },
    name: names?.[language] ?? name,
  }));
}

/** A value as a colour of the theme, when it is one, so people see its name. */
function named(look: Look, value: string | undefined, use: 'words' | 'behind' | 'line') {
  const same = look.colors.filter((color) => color.value === value).map(({ key }) => key);
  // Two colours of a theme can be the same, so take the one that is meant for this.
  const usual = { words: ['text'], behind: ['content', 'background'], line: ['line'] }[use];
  return usual.find((key) => same.includes(key)) ?? same[0] ?? value;
}
const namedBorder = (look: Look, border: Final['border']) =>
  border && { ...border, color: sure(named(look, border.color, 'line')) };
const purposeOf = (key: string) => (/background/i.test(key) ? 'behind' : 'words');

/** The style of a block, a column or a group: what someone can choose, and what applies now. */
export function StylePanel({
  id,
  styled,
  look,
  email,
  groups,
  direction,
  onChange,
}: {
  /** Of what this is about. The options that someone opened are of this one only. */
  id: string;
  styled: Styled;
  look: Look;
  email?: EmailStyle;
  groups: Group[];
  direction: 'ltr' | 'rtl';
  /** `what` is what changed, so typing in one field is one step for Undo. */
  onChange: (change: Partial<Style>, what: string) => void;
}) {
  const text = useEditorWords(styleWords);
  const colors = useThemeColors(look);
  const isGroup = useInPage() && styled.type === 'section';
  const all = isGroup ? groupInPage : optionsOf[styled.type];
  if (!all) {
    return null;
  }
  const style = styled.style ?? {};
  // From one side of the screen to the other, there is nothing to put a border around.
  const options = isGroup && style.width === 'full' ? { ...all, border: undefined } : all;
  // Text align is next to the style, for the blocks that had it before there was a style.
  const chosen: Style = { ...style, ...(styled.align && { align: styled.align }) };
  const now = resolve(look, email, groups, styled);
  const behind = behindOf(look, email, groups, styled, now);

  const from = (key: Key) => {
    if (chosen[key] !== undefined) {
      return undefined;
    }
    const origin = originOf(look, email, groups, styled, key);
    return origin === 'theme' || origin === 'block' ? undefined : text.from[origin];
  };
  const { sizes } = look;
  /** The field for one option of the style, with the value that counts when nobody chose one. */
  const field = (key: Key): ReactNode => {
    const label = labelOf(key);
    const hint = from(key);
    const set = (value: unknown) => onChange({ [key]: value } as Partial<Style>, key);
    switch (key) {
      case 'color':
      case 'linkColor':
      case 'background':
      case 'containerBackground':
        return (
          <ColorField
            {...{ label, hint, colors }}
            value={chosen[key]}
            inherited={named(look, now[key], purposeOf(key))}
            warning={
              key === 'color' || (key === 'linkColor' && now.linkColor)
                ? warn(sure(now[key]), behind, now)
                : undefined
            }
            onChange={set}
          />
        );
      case 'font':
        return (
          <Font {...{ label, hint, look }} value={chosen.font} now={now.font} onChange={set} />
        );
      case 'fontSize':
        return (
          <SizeField
            {...{ label, hint, sizes }}
            value={chosen.fontSize}
            inherited={now.fontSize}
            onChange={set}
          />
        );
      case 'align':
        return <Align {...{ label, hint, direction }} value={now.align} onChange={set} />;
      case 'verticalAlign':
        return (
          <Segmented
            label={label}
            value={now.verticalAlign ?? 'top'}
            onChange={set}
            options={[
              { value: 'top', label: text.tops.top, icon: AlignTopIcon },
              { value: 'middle', label: text.tops.middle, icon: AlignCenterVerticalIcon },
              { value: 'bottom', label: text.tops.bottom, icon: AlignBottomIcon },
            ]}
            iconsOnly
          />
        );
      case 'bold':
      case 'italic':
      case 'underline':
      case 'uppercase':
      case 'reverse':
        return (
          <Switch
            label={label}
            hint={key === 'reverse' ? text.reverseHint : hint}
            on={Boolean(now[key])}
            onChange={set}
          />
        );
      case 'padding':
      case 'innerPadding':
        return (
          <SidesField
            {...{ label, hint, direction }}
            value={chosen[key]}
            inherited={now[key]}
            onChange={set}
          />
        );
      case 'border':
        return (
          <BorderField
            {...{ label, hint, colors }}
            value={chosen.border}
            inherited={namedBorder(look, now.border)}
            onChange={set}
          />
        );
      case 'lineHeight':
        return (
          <Amount
            {...{ label, hint }}
            value={chosen.lineHeight}
            now={now.lineHeight}
            {...{ min: 1, max: 3, step: 0.1 }}
            onChange={set}
          />
        );
      case 'letterSpacing':
        return (
          <Amount
            {...{ label, hint }}
            unit="px"
            value={chosen.letterSpacing}
            now={now.letterSpacing ?? 0}
            {...{ min: -2, max: 20, step: 0.5 }}
            onChange={set}
          />
        );
      case 'width':
        if (isGroup) {
          return (
            <Switch
              label={label}
              hint={text.fullGroupHint}
              on={now.width === 'full'}
              onChange={(on) => set(on ? 'full' : undefined)}
            />
          );
        }
        return (
          <Stack>
            <Switch
              label={text.fullWidth}
              on={now.width === 'full' || (styled.type === 'line' && now.width === undefined)}
              onChange={(on) => set(on ? 'full' : styled.type === 'line' ? 200 : undefined)}
            />
            {now.width !== 'full' && (styled.type !== 'line' || now.width !== undefined) && (
              <Amount
                label={label}
                hint={isPicture ? text.ownWidth : undefined}
                unit="px"
                value={chosen.width as number}
                {...{ min: 1, max: 900 }}
                onChange={set}
              />
            )}
          </Stack>
        );
      case 'inner':
        return null;
      default: {
        const most = { borderRadius: 100, height: 900, gap: 100 }[key];
        return (
          <Amount
            {...{ label, hint }}
            unit="px"
            value={chosen[key]}
            now={now[key]}
            {...{ min: key === 'height' ? 1 : 0, max: most }}
            onChange={set}
          />
        );
      }
    }
  };

  const isButton = styled.type === 'button';
  const isPicture = styled.type === 'image' || styled.type === 'video';
  /**
   * What an option is called here. The same option can be about something else in another block.
   */
  const labelOf = (key: Key): string => {
    if (key === 'background' && isButton) {
      return text.buttonColor;
    }
    if (key === 'width' && isGroup) {
      return text.fullGroup;
    }
    if (styled.type === 'social') {
      if (key === 'background') {
        return text.iconColor;
      }
      if (key === 'containerBackground') {
        return text.options.background;
      }
    }
    if (styled.type === 'table') {
      if (key === 'border') {
        return text.cellBorder;
      }
      if (key === 'innerPadding') {
        return text.cellPadding;
      }
    }
    if (
      key === 'align' &&
      !['button', 'line', 'image', 'video', 'social', 'menu'].includes(styled.type)
    ) {
      return text.options.align;
    }
    if (key === 'align') {
      return text.alignSelf;
    }
    if (key === 'border' && styled.type === 'line') {
      return text.line;
    }
    if (key === 'height' && styled.type === 'cover') {
      return text.minHeight;
    }
    if (key === 'gap' && styled.type === 'gallery') {
      return text.gapOfPictures;
    }
    return text.options[key];
  };
  const warn = (color: string, on: string | undefined, final: Final) =>
    hardToRead(color, on, final) ? text.hardToRead : undefined;

  const groupOf = (title: Title, advanced: boolean) => {
    const all = Object.entries(options[title] ?? {}).filter(
      ([, where]) => where && (where === 'advanced') === advanced,
    ) as [Key, Where][];
    if (!all.length) {
      return null;
    }
    return (
      <OptionGroup
        key={`${id} ${title}`}
        title={text.titles[title]}
        heading={advanced ? 'h4' : 'h3'}
        options={all.map(([key, where]): GroupOption => ({
          key,
          label: labelOf(key),
          first: where !== 'menu',
          used: chosen[key] !== undefined,
          onReset: () => onChange({ [key]: undefined }, `reset ${key}`),
          children: field(key),
        }))}
        onResetAll={() =>
          onChange(Object.fromEntries(all.map(([key]) => [key, undefined])), `reset ${title}`)
        }
      />
    );
  };
  const usesAdvanced =
    Boolean(style.classes?.length || style.css) ||
    titles.some((title) =>
      Object.entries(options[title] ?? {}).some(
        ([key, where]) => where === 'advanced' && chosen[key as Key] !== undefined,
      ),
    );
  return (
    <Stack>
      {titles.map((title) => groupOf(title, false))}
      <Advanced key={id} open={usesAdvanced}>
        {titles.map((title) => groupOf(title, true))}
        {styled.type === 'column' && (
          <Inner style={style} colors={colors} onChange={(inner) => onChange({ inner }, 'inner')} />
        )}
        <Css {...{ look, style }} onChange={onChange} />
      </Advanced>
    </Stack>
  );
}

/** Whether a text has too little contrast. Large text needs less. */
export function hardToRead(color: string, on: string | undefined, { fontSize, bold }: Final) {
  const large = fontSize >= 24 || (bold && fontSize >= 18.66);
  return on !== undefined && contrast(color, on) < (large ? 3 : 4.5);
}

/** What the text is on. Nothing when that is not a colour. */
export function behindOf(
  look: Look,
  email: EmailStyle | undefined,
  groups: Group[],
  { type }: Styled,
  now: Final,
) {
  if (type === 'social' && now.containerBackground) {
    return now.containerBackground;
  }
  if (now.background && type !== 'social') {
    return now.background;
  }
  return backgroundIn(look, email, groups) ?? resolveEmail(look, email).contentBackground;
}

/** Closed until someone opens it, or when something in it was used already. */
function Advanced({ open, children }: { open: boolean; children: ReactNode }) {
  const text = useWords(styleWords);
  // It does not close or open by itself while someone is busy in it.
  const [first] = useState(open);
  return (
    <More title={text.advanced} open={first} flush>
      <Stack>{children}</Stack>
    </More>
  );
}

/** Left and right are what people see. An email keeps the start and the end, for any language. */
export function Align({
  label,
  hint,
  direction,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  direction: 'ltr' | 'rtl';
  value: Final['align'];
  onChange: (value: Final['align']) => void;
}) {
  const { aligns } = useWords(styleWords);
  const [left, right] = (
    direction === 'rtl' ? ['end', 'start'] : ['start', 'end']
  ) as Final['align'][];
  return (
    <div className="flex flex-col gap-1.5">
      <span aria-hidden className="text-[13.5px] leading-[18px] font-semibold">
        {label}
      </span>
      <div dir="ltr" className="rtl:text-end">
        <Segmented
          iconsOnly
          label={hint ? `${label}, ${hint}` : label}
          value={value}
          onChange={onChange}
          options={[
            { value: sure(left), label: aligns.left, icon: TextAlignLeftIcon },
            { value: 'center', label: aligns.center, icon: TextAlignCenterIcon },
            { value: sure(right), label: aligns.right, icon: TextAlignRightIcon },
          ]}
        />
      </div>
      {hint && (
        <span aria-hidden className="text-small text-text-muted">
          {hint}
        </span>
      )}
    </div>
  );
}

function Font({
  label,
  hint,
  look,
  value,
  now,
  onChange,
}: {
  label: string;
  hint?: string;
  look: Look;
  value?: string;
  /** As in `font-family`. */
  now: string;
  onChange: (value: string) => void;
}) {
  const all = [
    ...look.fonts.map(({ key, name }) => ({ value: key, label: name })),
    ...Object.entries(standardFonts).map(([value, { name }]) => ({ value, label: name })),
  ];
  const first = sure(now.split(',')[0]).replaceAll("'", '');
  return (
    <SelectField
      label={label}
      hint={hint}
      options={all}
      value={value ?? ''}
      placeholder={first}
      onChange={onChange}
    />
  );
}

/** A number that can have a part behind the comma. Empty means nothing chosen. */
function Amount({
  label,
  hint,
  unit,
  value,
  now,
  min,
  max,
  step = 1,
  onChange,
}: {
  label: string;
  hint?: string;
  unit?: string;
  value?: number;
  /** What applies while it is empty. */
  now?: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value?: number) => void;
}) {
  const text = useWords(styleWords);
  const { number } = useLanguage();
  const [typed, setTyped] = useState<string>();
  const fits = (typed: string) => {
    const amount = Number(typed);
    return typed !== '' && amount >= min && amount <= max && (step < 1 || Number.isInteger(amount));
  };
  const round = (amount: number) => Math.round(amount * 100) / 100;
  return (
    <div onBlur={() => setTyped(undefined)}>
      <NumberField
        {...{ label, hint, unit, min, max }}
        step={step < 1 ? 'any' : 1}
        placeholder={now === undefined ? undefined : String(round(now))}
        value={typed ?? value ?? ''}
        error={typed && !fits(typed) ? text.between(number(min), number(max)) : undefined}
        onChange={({ target }) => {
          setTyped(target.value);
          if (!target.value && !target.validity.badInput) {
            onChange(undefined);
          } else if (fits(target.value)) {
            onChange(Number(target.value));
          }
        }}
        onKeyDown={(event) => {
          const by = { ArrowUp: step, ArrowDown: -step }[event.key];
          if (!by) {
            return;
          }
          // Goes on from the value that applies, not from the lowest one.
          event.preventDefault();
          const from = Number(event.currentTarget.value || (now ?? min));
          setTyped(undefined);
          onChange(round(Math.min(max, Math.max(min, from + by))));
        }}
      />
    </div>
  );
}

/** The second box in a column, inside its padding. */
function Inner({
  style,
  colors,
  onChange,
}: {
  style: Style;
  colors: ReturnType<typeof useThemeColors>;
  onChange: (inner: Style['inner']) => void;
}) {
  const text = useWords(styleWords);
  const inner = style.inner ?? {};
  const set = (change: NonNullable<Style['inner']>) => onChange(mergeStyle(inner, change));
  const option = (key: keyof typeof inner, children: ReactNode): GroupOption => ({
    ...{ key, first: true, label: text.options[key], used: inner[key] !== undefined, children },
    onReset: () => set({ [key]: undefined }),
  });
  return (
    <OptionGroup
      title={text.inner}
      heading="h4"
      onResetAll={() => onChange(undefined)}
      options={[
        option(
          'background',
          <ColorField
            label={text.options.background}
            hint={text.innerHint}
            colors={colors}
            value={inner.background}
            onChange={(background) => set({ background })}
          />,
        ),
        option(
          'border',
          <BorderField
            label={text.options.border}
            colors={colors}
            value={inner.border}
            onChange={(border) => set({ border })}
          />,
        ),
        option(
          'borderRadius',
          <Amount
            label={text.options.borderRadius}
            unit="px"
            {...{ min: 0, max: 100 }}
            value={inner.borderRadius}
            onChange={(borderRadius) => set({ borderRadius })}
          />,
        ),
      ]}
    />
  );
}

const goodClass = (name: string) => /^[a-z][\w-]{0,40}$/i.test(name) && !/^(v|mj|mso)-/i.test(name);

/** CSS classes and custom CSS. */
function Css({
  look,
  style,
  onChange,
}: {
  look: Look;
  style: Pick<Style, 'classes' | 'css'>;
  onChange: (change: Pick<Style, 'classes' | 'css'>, what: string) => void;
}) {
  const text = useWords(styleWords);
  const { language } = useLanguage();
  const { classes = [] } = style;
  const [wrong, setWrong] = useState<string>();
  /** CSS with a mistake is not in the email yet. */
  const [typed, setTyped] = useState<string>();
  const mistake = typed === undefined ? undefined : findCssMistake(typed);
  const offered = look.classes ?? [];
  const unknown = classes.filter(
    (name) => !offered.some(({ key }) => key === name) && !look.css?.includes(`.${name}`),
  );
  const setClasses = (next: string[]) => {
    const bad = next.find((name) => !goodClass(name));
    setWrong(bad);
    if (!bad) {
      onChange({ classes: next.length ? next.slice(0, 10) : undefined }, 'classes');
    }
  };
  return (
    <>
      <div className="flex flex-col gap-2">
        <TagField
          label={text.classes}
          hint={unknown.length ? text.noStyleFor(unknown.join(', ')) : text.classesHint}
          error={wrong && text.badClass(wrong)}
          values={classes}
          onChange={setClasses}
        />
        {offered.length > 0 && (
          <div role="group" aria-label={text.classesOfTheme} className="flex flex-wrap gap-1.5">
            {offered.map(({ key, name, names }) => {
              const on = classes.includes(key);
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={on}
                  onClick={() =>
                    setClasses(on ? classes.filter((one) => one !== key) : [...classes, key])
                  }
                  className="min-h-7 rounded-tag border border-control-border px-2 text-small hover:bg-quiet-hover aria-pressed:bg-surface-strong aria-pressed:font-semibold max-sm:min-h-11"
                >
                  {names?.[language] ?? name}
                </button>
              );
            })}
          </div>
        )}
      </div>
      <CodeField
        label={text.css}
        hint={text.cssHint}
        rows={6}
        maxLength={10_000}
        value={typed ?? style.css ?? ''}
        line={mistake?.line}
        error={mistake && text.cssWrong[mistake.problem](mistake.detail)}
        onChange={({ target }) => {
          setTyped(target.value);
          if (!findCssMistake(target.value)) {
            onChange({ css: target.value || undefined }, 'css');
          }
        }}
      />
    </>
  );
}

const levels = [1, 2, 3, 4, 5, 6] as const;

/** The look of the whole email, below its theme. */
export function EmailStylePanel({
  look,
  style = {},
  direction,
  width,
  onChange,
}: {
  look: Look;
  style?: EmailStyle;
  direction: 'ltr' | 'rtl';
  /** The field for the width, which is not a style of a block. */
  width: ReactNode;
  onChange: (change: EmailStyle) => void;
}) {
  const text = useWords(styleWords);
  const colors = useThemeColors(look);
  const [level, setLevel] = useState<HeadingLevel>(1);
  const around = resolveEmail(look, style);
  const words = resolve(look, style, [], { type: 'text' });
  const heading = resolve(look, style, [], { type: 'heading', level });
  const button = resolve(look, style, [], { type: 'button' });
  const { headings = {}, buttons = {} } = style;
  const own = headings[level] ?? {};
  const setHeadings = (change: Partial<typeof headings>) =>
    onChange({ headings: mergeStyle(headings, change) });
  const setHeading = (change: Partial<typeof own>) =>
    setHeadings({ [level]: mergeStyle(own, change) });
  const setButtons = (change: Partial<typeof buttons>) =>
    onChange({ buttons: mergeStyle(buttons, change) });
  const hard = (final: Final, on: string) => {
    const large = final.fontSize >= 24 || (final.bold && final.fontSize >= 18.66);
    return contrast(final.color, on) < (large ? 3 : 4.5) ? text.hardToRead : undefined;
  };
  /** One option of a part of the style. `part` is what someone chose in it. */
  const option = <Part extends object>(
    { part, set }: { part: Part; set: (change: Partial<Part>) => void },
    key: keyof Part & string,
    field: ReactNode,
    { label = options[key as keyof typeof options], first = true } = {},
  ): GroupOption => ({
    ...{ key, label, first, children: field, used: part[key] !== undefined },
    onReset: () => set({ [key]: undefined } as Partial<Part>),
  });
  const color = (
    label: string,
    value: string | undefined,
    inherited: string | undefined,
    onPick: (value: string) => void,
    warning?: string,
  ) => {
    const use = [options.background, text.contentBackground, text.buttonColor].includes(label);
    return (
      <ColorField
        {...{ label, colors, value, warning }}
        inherited={named(look, inherited, use ? 'behind' : 'words')}
        onChange={onPick}
      />
    );
  };
  const { options } = text;
  const { sizes } = look;
  const all = { part: style, set: onChange };
  const ofHeadings = { part: headings, set: setHeadings };
  const ofButtons = { part: buttons, set: setButtons };
  const clear = (keys: (keyof EmailStyle)[]) => () =>
    onChange(Object.fromEntries(keys.map((key) => [key, undefined])));
  const rare = { first: false };
  const on = around.contentBackground;

  return (
    <Stack>
      <OptionGroup
        title={text.titles.color}
        onResetAll={clear(['background', 'contentBackground', 'color', 'linkColor'])}
        options={[
          option(
            all,
            'background',
            color(options.background, style.background, around.background, (background) =>
              onChange({ background }),
            ),
          ),
          option(
            all,
            'contentBackground',
            color(text.contentBackground, style.contentBackground, on, (contentBackground) =>
              onChange({ contentBackground }),
            ),
            { label: text.contentBackground },
          ),
          option(
            all,
            'color',
            color(
              options.color,
              style.color,
              words.color,
              (color) => onChange({ color }),
              hard(words, on),
            ),
          ),
          option(
            all,
            'linkColor',
            color(options.linkColor, style.linkColor, words.linkColor ?? words.color, (linkColor) =>
              onChange({ linkColor }),
            ),
          ),
        ]}
      />
      <OptionGroup
        title={text.titles.typography}
        onResetAll={clear(['font', 'fontSize', 'lineHeight'])}
        options={[
          option(
            all,
            'font',
            <Font
              {...{ label: options.font, look, value: style.font, now: words.font }}
              onChange={(font) => onChange({ font })}
            />,
          ),
          option(
            all,
            'fontSize',
            <SizeField
              {...{ label: options.fontSize, sizes, value: style.fontSize }}
              inherited={words.fontSize}
              onChange={(fontSize) => onChange({ fontSize })}
            />,
          ),
          option(
            all,
            'lineHeight',
            <Amount
              {...{ label: options.lineHeight, value: style.lineHeight, now: words.lineHeight }}
              {...{ min: 1, max: 3, step: 0.1 }}
              onChange={(lineHeight) => onChange({ lineHeight })}
            />,
            rare,
          ),
        ]}
      />
      <OptionGroup
        title={text.titles.headings}
        onResetAll={clear(['headings'])}
        options={[
          option(
            ofHeadings,
            'font',
            <Font
              {...{ label: options.font, look, value: headings.font, now: heading.font }}
              onChange={(font) => setHeadings({ font })}
            />,
          ),
          {
            ...{ key: 'level', label: text.level(level), first: true },
            used: headings[level] !== undefined,
            onReset: () => setHeadings({ [level]: undefined }),
            children: (
              <Stack>
                <SelectField
                  label={text.levelToStyle}
                  options={levels.map((level) => ({
                    value: String(level),
                    label: text.level(level),
                  }))}
                  value={String(level)}
                  onChange={(level) => setLevel(Number(level) as HeadingLevel)}
                />
                <SizeField
                  {...{ label: options.fontSize, sizes, value: own.fontSize }}
                  inherited={heading.fontSize}
                  onChange={(fontSize) => setHeading({ fontSize })}
                />
                {color(
                  options.color,
                  own.color,
                  heading.color,
                  (color) => setHeading({ color }),
                  hard(heading, on),
                )}
                <Amount
                  key={level}
                  {...{ label: options.lineHeight, value: own.lineHeight }}
                  {...{ now: heading.lineHeight, min: 1, max: 3, step: 0.1 }}
                  onChange={(lineHeight) => setHeading({ lineHeight })}
                />
                <Switch
                  label={options.bold}
                  on={Boolean(heading.bold)}
                  onChange={(bold) => setHeading({ bold })}
                />
                <Switch
                  label={options.uppercase}
                  on={Boolean(heading.uppercase)}
                  onChange={(uppercase) => setHeading({ uppercase })}
                />
              </Stack>
            ),
          },
        ]}
      />
      <OptionGroup
        title={text.titles.buttons}
        onResetAll={clear(['buttons'])}
        options={[
          option(
            ofButtons,
            'background',
            color(text.buttonColor, buttons.background, button.background, (background) =>
              setButtons({ background }),
            ),
            { label: text.buttonColor },
          ),
          option(
            ofButtons,
            'color',
            color(
              options.color,
              buttons.color,
              button.color,
              (color) => setButtons({ color }),
              button.background && hard(button, button.background),
            ),
          ),
          option(
            ofButtons,
            'font',
            <Font
              {...{ label: options.font, look, value: buttons.font, now: button.font }}
              onChange={(font) => setButtons({ font })}
            />,
            rare,
          ),
        ]}
      />
      <OptionGroup
        title={text.titles.layout}
        onResetAll={clear(['width', 'padding', 'border', 'borderRadius'])}
        options={[
          option(all, 'width', width),
          option(
            all,
            'padding',
            <SidesField
              {...{ label: options.padding, direction, value: style.padding }}
              inherited={around.padding}
              onChange={(padding) => onChange({ padding })}
            />,
            rare,
          ),
          option(
            all,
            'border',
            <BorderField
              {...{ label: options.border, colors, value: style.border }}
              inherited={namedBorder(look, around.border)}
              onChange={(border) => onChange({ border })}
            />,
            rare,
          ),
          option(
            all,
            'borderRadius',
            <Amount
              {...{ label: options.borderRadius, unit: 'px', value: style.borderRadius }}
              {...{ now: around.borderRadius ?? 0, min: 0, max: 100 }}
              onChange={(borderRadius) => onChange({ borderRadius })}
            />,
            rare,
          ),
        ]}
      />
      <Advanced open={Boolean(style.classes?.length || style.css)}>
        <Css {...{ look, style }} onChange={onChange} />
      </Advanced>
    </Stack>
  );
}

/** Whether a block has options for its look. */
export const hasStyle = ({ type }: Block) => type in optionsOf;
