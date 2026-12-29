import { colourOf, contrast, mix, resolve, resolveEmail, type Theme } from './email-style.ts';
import { sure } from './sure.ts';

/**
 * How a form looks with a theme. The page of the form, the script on a website and the builder all use
 * these values, as CSS variables that start with `--vf-`. The builder uses this too, so nothing in here
 * needs the server.
 */
export interface FormLook {
  /** Behind the questions. */
  paper: string;
  /** Around the form. */
  edge: string;
  corner: string;
  text: string;
  /** Help texts and placeholders. */
  muted: string;
  link: string;
  /** What is chosen, and around what has the keyboard. */
  accent: string;
  /** Behind the progress and a slider. */
  track: string;
  error: string;
  font: string;
  size: string;
  height: string;
  'heading-font': string;
  'heading-color': string;
  'field-paper': string;
  'field-text': string;
  'field-line': string;
  'field-corner': string;
  'button-paper': string;
  'button-text': string;
  'button-hover': string;
  'button-corner': string;
  'button-font': string;
}

/** Without a theme, a form has the look of Vocator itself. */
export const vocatorLook: FormLook = {
  ...{ paper: '#ffffff', edge: '1px solid #eddfe4', corner: '14px' },
  ...{ text: '#1f1f1f', muted: '#6b6b6b', link: '#7a1f45', accent: '#7a1f45', track: '#eddfe4' },
  error: '#a32a0a',
  font: "'Hanken Grotesk', system-ui, 'Helvetica Neue', Arial, sans-serif",
  ...{ size: '16px', height: '1.5625' },
  'heading-font': "'Ysabeau Office', 'Gill Sans', 'Trebuchet MS', sans-serif",
  'heading-color': '#1f1f1f',
  ...{ 'field-paper': '#ffffff', 'field-text': '#1f1f1f' },
  ...{ 'field-line': '#957886', 'field-corner': '8px' },
  ...{ 'button-paper': '#b3310f', 'button-text': '#ffffff', 'button-hover': '#96280c' },
  ...{ 'button-corner': '8px', 'button-font': 'inherit' },
};

/** In the builder, for a form that takes over the look of a website that Vocator does not know. */
export const plainLook: FormLook = {
  ...vocatorLook,
  ...{ edge: '1px dashed #767676', corner: '0px', track: '#dddddd' },
  ...{ muted: '#595959', link: '#1f1f1f', accent: '#1f1f1f', error: '#1f1f1f' },
  ...{ font: 'system-ui, sans-serif', 'heading-font': 'inherit' },
  ...{ 'field-line': '#767676', 'field-corner': '2px' },
  ...{ 'button-paper': '#595959', 'button-hover': '#454545', 'button-corner': '2px' },
};

/** Black or white, whatever is easier to read there. */
const opposite = (behind: string) =>
  contrast('#000000', behind) >= contrast('#ffffff', behind) ? '#000000' : '#ffffff';

/** The colour itself when people can see it well enough there, and else the closest one that they can. */
export function readable(colour: string, behind: string, least: number) {
  const end = opposite(behind);
  for (let share = 0; share < 1; share += 0.05) {
    const made = mix(colour, end, share);
    if (contrast(made, behind) >= least) {
      return made;
    }
  }
  return end;
}

/** WCAG asks this of text, and of what someone has to see to use it. */
const [ofText, ofShape] = [4.5, 3];

/**
 * What a theme says about forms, and else what it says about everything. A theme is made for emails,
 * where nobody has to find a field, so its colours become a little stronger where that is needed.
 */
export function lookOf(theme: Theme): FormLook {
  const { box = {}, fields = {}, buttons = {} } = theme.forms ?? {};
  const color = (name?: string) => colourOf(theme, name);
  const email = resolveEmail(theme, undefined);
  const text = resolve(theme, undefined, [], { type: 'text' });
  const heading = resolve(theme, undefined, [], { type: 'heading', level: 1 });
  const button = resolve(theme, undefined, [], { type: 'button' });
  const paper = color(box.background) ?? email.contentBackground;
  const main = sure(color('main'));
  const line = sure(color('line'));
  const words = readable(text.color, paper, ofText);
  const field = color(fields.background) ?? paper;
  const send = color(buttons.background) ?? button.background ?? main;
  const sendText = readable(color(buttons.color) ?? button.color, send, ofText);
  const border = (from: { width: number; style: string; color?: string }, color: string) =>
    `${from.width}px ${from.style} ${color}`;
  return {
    paper,
    edge: border(box.border ?? { width: 1, style: 'solid' }, color(box.border?.color) ?? line),
    corner: `${box.borderRadius ?? email.borderRadius ?? 8}px`,
    text: words,
    muted: readable(sure(color('muted')), paper, ofText),
    link: readable(text.linkColor ?? main, paper, ofText),
    accent: readable(main, paper, ofShape),
    track: line,
    error: readable('#a32a0a', paper, ofText),
    font: text.font,
    size: `${text.fontSize}px`,
    height: String(text.lineHeight),
    'heading-font': heading.font,
    'heading-color': readable(heading.color, paper, ofText),
    'field-paper': field,
    'field-text': readable(color(fields.color) ?? text.color, field, ofText),
    'field-line': readable(color(fields.borderColor) ?? line, paper, ofShape),
    'field-corner': `${fields.borderRadius ?? 8}px`,
    'button-paper': send,
    'button-text': sendText,
    // Away from the text on it, so that stays easy to read.
    'button-hover': mix(send, opposite(sendText), 0.16),
    'button-corner': `${buttons.borderRadius ?? button.borderRadius ?? 8}px`,
    'button-font': button.font,
  };
}

/** For the `style` of an element. */
export const variablesOf = (look: FormLook) => ({
  ...Object.fromEntries(Object.entries(look).map(([name, value]) => [`--vf-${name}`, value])),
  // The browser draws a list, a date and a tick itself, and has to know what they are on.
  colorScheme: opposite(look['field-paper']) === '#000000' ? 'light' : 'dark',
});

export const cssOf = (look: FormLook) =>
  `.vocator-form{${Object.entries(variablesOf(look))
    .map(([name, value]) => `${name === 'colorScheme' ? 'color-scheme' : name}:${value}`)
    .join(';')}}`;
