import { expect, test } from 'vitest';

import {
  contrast,
  EmailStyle,
  originOf,
  ownLook,
  passedOn,
  resolve,
  resolveEmail,
  standardFonts,
  Style,
  Theme,
  type Group,
  type Styled,
} from './email-style.ts';
import { sure } from './sure.ts';

const theme: Theme = {
  ...ownLook,
  name: 'Clay',
  colors: ownLook.colors
    .map((color) => (color.key === 'main' ? { ...color, value: '#7a1f45' } : color))
    .concat({ key: 'sand', name: 'Sand', value: '#f4ead8' }),
  fonts: [{ key: 'lora', name: 'Lora', stack: '"Lora"', fallback: 'georgia' }],
  sizes: { s: 12, m: 17, l: 22, xl: 32 },
  style: {},
};
const text: Styled = { type: 'text' };
const steps = ['email', 'section', 'columns', 'column', 'block'] as const;

test('the closest choice wins, for everything that a group passes on', () => {
  const values = {
    color: ['#000001', '#000002', '#000003', '#000004', '#000005', '#000006'],
    linkColor: ['#000001', '#000002', '#000003', '#000004', '#000005', '#000006'],
    font: ['arial', 'georgia', 'verdana', 'tahoma', 'times', 'courier'],
    fontSize: [11, 12, 13, 14, 15, 18],
    lineHeight: [1.1, 1.2, 1.3, 1.4, 1.5, 1.6],
    align: ['end', 'center', 'end', 'center', 'end', 'center'],
  };
  for (const key of passedOn) {
    const final = (value: unknown) =>
      key === 'font' ? sure(standardFonts[value as string]).stack : value;
    // One more step each time, so every step wins from all before it.
    for (let last = 0; last <= steps.length; last++) {
      const at = (step: number): Style | undefined =>
        step <= last ? { [key]: values[key][step] } : undefined;
      const look = { ...theme, style: { [key]: values[key][0] } };
      const groups: Group[] = [
        { kind: 'section', style: at(2) },
        { kind: 'columns', style: at(3) },
        { kind: 'column', style: at(4) },
      ];
      const block = { ...text, style: at(5) };
      const email = at(1) as EmailStyle | undefined;
      expect(resolve(look, email, groups, block)[key], `${key} ${last}`).toBe(
        final(values[key][last]),
      );
      expect(originOf(look, email, groups, block, key)).toBe(last ? steps[last - 1] : 'theme');
    }
  }
});

test('boxes belong to the group itself', () => {
  const box: Style = {
    background: '#ff0000',
    padding: { top: 50 },
    border: { width: 2, style: 'solid', color: '#ff0000' },
    borderRadius: 9,
    bold: true,
    letterSpacing: 3,
  };
  for (const type of ['text', 'heading', 'button', 'line']) {
    expect(resolve(theme, undefined, [{ kind: 'column', style: box }], { type })).toEqual(
      resolve(theme, undefined, [], { type }),
    );
  }
  const column = resolve(theme, undefined, [], { type: 'column', style: box });
  expect(column).toMatchObject({
    background: '#ff0000',
    padding: { top: 50, end: 0, bottom: 0, start: 0 },
  });
  expect(resolve(theme, undefined, [], { type: 'column' })).not.toHaveProperty('padding');
});

test('a red column does not make a button red, and a heading keeps its size', () => {
  const style: Style = {
    ...{ color: '#ff0000', linkColor: '#ff0000', font: 'georgia' },
    ...{ fontSize: 40, lineHeight: 3, align: 'end' },
  };
  const groups: Group[] = [{ kind: 'column', style }];
  const button = resolve(theme, undefined, groups, { type: 'button' });
  expect(button).toMatchObject({
    ...{ color: '#ffffff', background: '#7a1f45', fontSize: 17, lineHeight: 1.2, align: 'end' },
    font: sure(standardFonts.georgia).stack,
  });
  // Also when the whole email is red, or bigger.
  expect(resolve(theme, { ...style, width: undefined }, [], { type: 'button' })).toMatchObject({
    ...{ color: '#ffffff', background: '#7a1f45', fontSize: 17 },
  });
  const heading = resolve(theme, undefined, groups, { type: 'heading', level: 3 });
  expect(heading).toMatchObject({ color: '#ff0000', fontSize: 20, lineHeight: 1.4, align: 'end' });
  expect(heading.font).toBe(sure(standardFonts.georgia).stack);
  // What is chosen on the block itself always counts.
  const own = { color: '#00ff00', fontSize: 11 };
  for (const type of ['button', 'heading', 'text']) {
    expect(resolve(theme, undefined, groups, { type, style: own })).toMatchObject(own);
  }
});

test('a link keeps the link color, and has the color of its text when there is none', () => {
  const red: Group[] = [{ kind: 'column', style: { color: '#ff0000' } }];
  expect(resolve(ownLook, undefined, red, text)).not.toHaveProperty('linkColor');
  const linked = { ...theme, style: { linkColor: 'main' } };
  expect(resolve(linked, undefined, red, text)).toMatchObject({
    ...{ color: '#ff0000', linkColor: '#7a1f45' },
  });
});

test('headings and buttons of the email come before what the email says about all text', () => {
  const email: EmailStyle = {
    ...{ color: '#000001', font: 'georgia' },
    headings: { font: 'verdana', 2: { color: '#000002', fontSize: 'xl', uppercase: true } },
    buttons: { font: 'tahoma', background: 'sand' },
  };
  const heading = (level: 1 | 2, groups: Group[] = []) =>
    resolve(theme, email, groups, { type: 'heading', level });
  expect(heading(2)).toMatchObject({ color: '#000002', fontSize: 32, uppercase: true, bold: true });
  expect(heading(1)).toMatchObject({ color: '#000001', fontSize: 28 });
  expect(heading(1).font).toBe(sure(standardFonts.verdana).stack);
  expect(heading(2, [{ kind: 'column', style: { color: '#000003' } }]).color).toBe('#000003');
  const button = resolve(theme, email, [], { type: 'button' });
  expect(button).toMatchObject({ background: '#f4ead8', font: sure(standardFonts.tahoma).stack });
  expect(originOf(theme, email, [], { type: 'button' }, 'background')).toBe('email');
});

test('a theme that leaves out a heading level uses the next larger one', () => {
  const look: Theme = {
    ...theme,
    style: { headings: { 2: { fontSize: 30, color: 'main' }, 4: { fontSize: 19 } } },
  };
  const sizes = ([1, 2, 3, 4, 5, 6] as const).map(
    (level) => resolve(look, undefined, [], { type: 'heading', level }).fontSize,
  );
  expect(sizes).toEqual([28, 30, 30, 19, 19, 19]);
  expect(resolve(look, undefined, [], { type: 'heading', level: 3 }).color).toBe('#7a1f45');
  // That is only for a theme. In the email, a level that nobody changed stays as it is.
  const email: EmailStyle = { headings: { 1: { fontSize: 50 } } };
  expect(resolve(theme, email, [], { type: 'heading', level: 2 }).fontSize).toBe(24);
});

test('a name follows the theme, and a value stays the same', () => {
  const block = (style: Style): Styled => ({ type: 'text', style });
  const named = block({ color: 'main', fontSize: 'l' });
  const custom = block({ color: '#123456', fontSize: 23 });
  expect(resolve(ownLook, undefined, [], named)).toMatchObject({ color: '#1f1f1f', fontSize: 20 });
  expect(resolve(theme, undefined, [], named)).toMatchObject({ color: '#7a1f45', fontSize: 22 });
  for (const look of [ownLook, theme]) {
    expect(resolve(look, undefined, [], custom)).toMatchObject({ color: '#123456', fontSize: 23 });
  }
  expect(resolve(theme, undefined, [], block({ font: 'lora' })).font).toBe(
    "'Lora', Georgia, Times, serif",
  );
});

test('a name that the theme does not know counts as not chosen', () => {
  const unknown: Style = {
    ...{ color: 'gone', linkColor: 'gone', background: 'gone', font: 'gone' },
    border: { width: 1, style: 'solid', color: 'gone' },
  };
  const email: EmailStyle = { color: '#0000ff' };
  const block = { type: 'text', style: unknown };
  const final = resolve(theme, email, [{ kind: 'column', style: unknown }], block);
  expect(final).toMatchObject({ color: '#0000ff', font: sure(standardFonts.arial).stack });
  expect(sure(final.border).color).toBe('#d9d9d9');
  expect(final).not.toHaveProperty('background');
  expect(originOf(theme, email, [], block, 'color')).toBe('email');
  // Names that every object has are no fonts or colours.
  for (const name of ['constructor', 'toString', '__proto__']) {
    const style = { font: name, color: name };
    expect(resolve(theme, undefined, [], { type: 'text', style })).toEqual(
      resolve(theme, undefined, [], text),
    );
  }
  // Even with a broken theme there is always a colour.
  const broken = { ...theme, colors: [], style: { color: 'gone', background: 'gone' } };
  expect(resolve(broken, undefined, [], text).color).toBe('#1f1f1f');
  expect(resolveEmail(broken, undefined).background).toBe('#ffffff');
});

test('padding is chosen for each side', () => {
  const block = { type: 'button', style: { padding: { top: 0 }, innerPadding: { start: 40 } } };
  expect(resolve(theme, undefined, [], block)).toMatchObject({
    padding: { top: 0, end: 25, bottom: 10, start: 25 },
    innerPadding: { top: 14, end: 24, bottom: 14, start: 40 },
  });
  expect(resolveEmail(theme, { padding: { start: 5 } }).padding).toEqual({
    ...{ top: 20, end: 0, bottom: 20, start: 5 },
  });
});

test('values that are not one are refused', () => {
  const good = (style: object) => Style.safeParse(style).success;
  expect(
    good({
      ...{ color: 'main', background: '#0a0b0c', fontSize: 'xl', width: 'full', classes: ['a-b'] },
      ...{ letterSpacing: -2, lineHeight: 1.45, css: '& { color: red }' },
    }),
  ).toBe(true);
  for (const style of [
    ...['#FFFFFF', '#fff', 'Red', 'red;', 'rgb(0,0,0)', '#123456"', '', 'a b'].map((color) => ({
      color,
    })),
    ...[7, 97, '16', '16px', 'xxl', NaN, Infinity].map((fontSize) => ({ fontSize })),
    ...[{ top: -1 }, { top: 201 }, { top: '1px' }, 5].map((padding) => ({ padding })),
    ...[
      { width: 9, style: 'solid', color: 'line' },
      { width: 1, style: 'double', color: 'line' },
      { width: 1, style: 'solid', color: 'red;}' },
    ].map((border) => ({ border })),
    ...['a b', '1a', 'v-1', 'V-2', 'mj-column-per-50', 'mso-x', 'a"', ''].map((name) => ({
      classes: [name],
    })),
    { classes: Array(11).fill('a') },
    { font: 'Arial, x' },
    { lineHeight: 0.9 },
    { letterSpacing: 21 },
    { align: 'left' },
    { width: '100%' },
    { color: null },
    { css: 'a { background: url(x) }' },
    { css: ' '.repeat(10_001) },
  ]) {
    expect(good(style), JSON.stringify(style)).toBe(false);
  }
  const { error } = Style.safeParse({ css: 'a { color: red }\n@import "x";' });
  expect(sure(error).issues[0]).toMatchObject({
    ...{ path: ['css'], message: 'Line 2: @import', params: { line: 2, problem: 'load' } },
  });
  expect(EmailStyle.safeParse({ width: 600, headings: { 7: {} } }).data).toEqual({
    ...{ width: 600, headings: {} },
  });
});

test('a theme has its own colors and only names of fonts', () => {
  expect(Theme.safeParse(ownLook).error).toBeUndefined();
  expect(Theme.safeParse(theme).error).toBeUndefined();
  const good = (change: object) => Theme.safeParse({ ...theme, ...change }).success;
  expect(good({ colors: [{ key: 'main', name: 'Main', value: 'red' }] })).toBe(false);
  const stack = (stack: string) =>
    good({ fonts: [{ key: 'a', name: 'A', stack, fallback: 'arial' }] });
  for (const name of ['Lora', '"Open Sans", Arial', "'A B',sans-serif"]) {
    expect(stack(name), name).toBe(true);
  }
  for (const name of ["'A", 'A;color:red', 'url(x)', '"A" onclick="', '', 'A,,B', 'a\\62']) {
    expect(stack(name), name).toBe(false);
  }
  expect(good({ fonts: [{ key: 'a', name: 'A', stack: 'A', fallback: 'constructor' }] })).toBe(
    false,
  );
});

test('the contrast is calculated as WCAG does', () => {
  expect(contrast('#000000', '#ffffff')).toBeCloseTo(21);
  expect(contrast('#ffffff', '#ffffff')).toBe(1);
  expect(contrast('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
  expect(contrast('#ffffff', '#777777')).toBeCloseTo(4.48, 2);
});
