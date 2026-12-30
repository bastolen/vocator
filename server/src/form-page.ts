import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Sent } from './form-answers.ts';
import { createChecks, isMatch, shownQuestions, type Checks } from './form-conditions.ts';
import {
  directionOf,
  hasSteps,
  headingOf,
  languageOf,
  questionsIn,
  type FormBlock,
  type FormContent,
  type FormLeaf,
  type FormLine,
  type Question,
} from './form-content.ts';
import type { PluginQuestions } from './form-questions.ts';
import { cssOf, vocatorLook, type FormLook } from './form-style.ts';
import { countries } from './fuzzy.ts';
import { sure } from './sure.ts';

/**
 * The page with a form, for visitors. It is plain HTML that works without JavaScript, because many
 * websites do not allow scripts. Its look comes from
 * `form-style.ts`, as in the builder.
 */

const read = (name: string) => readFileSync(join(import.meta.dirname, name), 'utf8');
const layout = read('form-layout.css');
const themed = read('form-theme.css');
// The browser decides in the same way as the server what is there.
const shared = `${isMatch}\n${read('form-run.js')}`;
const script = `'use strict'
${shared}
runForm(document.querySelector('main'), {
  canFetch: self.origin !== 'null',
  read: (html) => new DOMParser().parseFromString(html, 'text/html').querySelector('main'),
  // The website itself goes there, and not only the frame with the form.
  leave(page) {
    try {
      top.location.href = page
    } catch {
      location.href = page
    }
  },
  goUp: () => scrollTo({ top: 0 }),
})
`;
/** What a website loads. Everything is inside a function, so the website cannot have the same names. */
export const embedScript = `;(() => {
'use strict'
${shared}
${read('form-embed.js')}
})()
`;

/** All styles of a form. With the look of a website, Vocator only says where everything is. */
export const stylesOf = (look: FormLook | 'website') =>
  look === 'website' ? layout : `${layout}${themed}${cssOf(look)}`;

/** Around a form that has no look of its own, for on a page of Vocator. */
const plain = '.vocator-form{padding:10px;font:16px/1.5 system-ui,sans-serif;color:#1f1f1f}';

/**
 * What this page may do: load pictures of Vocator, run its own script, and send the form back.
 * `websites` says which ones can put it in a frame.
 */
export function formHeaders(after?: FormContent['after'], websites = '*') {
  const page = after?.type === 'page' && URL.canParse(after.link) ? new URL(after.link).origin : '';
  return {
    'Content-Security-Policy': [
      "default-src 'none'",
      "img-src 'self'",
      "style-src 'unsafe-inline'",
      `script-src 'sha256-${createHash('sha256').update(script).digest('base64')}'`,
      "connect-src 'self'",
      "base-uri 'none'",
      // Some browsers also look at where the answer to the form sends them.
      `form-action 'self' ${page}`.trim(),
      `frame-ancestors ${websites}`,
    ].join('; '),
    // Someone who goes back gets a new form, and not one that was sent already.
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex',
  };
}

const safe = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** Makes a text safe for in HTML, also in an attribute with quotes. */
export const escape = (text: string | number) =>
  String(text).replace(/[&<>"']/g, (sign) => safe[sign as keyof typeof safe]);

/** The code of a text, for in an attribute that the script reads. */
const data = (name: string, value: unknown) => ` data-${name}="${escape(JSON.stringify(value))}"`;

/** An attribute with its value, or nothing when there is none. */
const attribute = (name: string, value?: string | number) =>
  value === undefined || value === '' ? '' : ` ${name}="${escape(value)}"`;

export interface Picture {
  path: string;
  width: number;
  height: number;
}

export interface Drawing {
  content: FormContent;
  /** Where the form goes. */
  action: string;
  /** Says when someone opened it. */
  token: string;
  /** What the script has to solve. */
  puzzle: string;
  plugins: PluginQuestions;
  pictures: Map<string, Picture>;
  /** What someone filled in before, or what the website filled in for them. */
  sent: Sent;
  /** Whether they sent it. Then the defaults do not count any more. */
  isSent: boolean;
  errors: Map<string, string>;
  /** Whether something went wrong that is not about an answer. */
  failed?: boolean;
  /** The language of the browser, for when the form has none. */
  language: string;
  /** `website` has no look of its own. Only the preview shows that, because a frame has the theme. */
  look: FormLook | 'website';
}

/** What drawing a block needs to know of the whole form. */
interface Page extends Drawing {
  checksOf: ReturnType<typeof createChecks>;
  /** The questions that were there for who sent it. The others start as they do in a new form. */
  seen: Set<string>;
}

export function drawForm(drawing: Drawing) {
  const { content, action, token, puzzle, errors, failed, plugins, sent } = drawing;
  const { blocks, texts, after } = content;
  const form: Page = {
    ...{ ...drawing, checksOf: createChecks(blocks, plugins.baseOf) },
    seen: new Set(shownQuestions(blocks, sent, plugins.baseOf).map(({ block }) => block.id)),
  };
  const titles = new Map(questionsIn(blocks).map((block) => [block.id, block]));
  const isLong = hasSteps(blocks);
  const wrong =
    errors.size > 0 &&
    `<div class="vf-wrong" role="alert" tabindex="-1" autofocus><strong>${escape(texts.wrong)}</strong><ul>${[
      ...errors,
    ]
      .map(([id, error]) => {
        const block = sure(titles.get(id));
        return `<li><a href="#${firstField(block)}">${escape(block.title)}</a>: ${escape(error)}</li>`;
      })
      .join('')}</ul></div>`;
  return drawPage(
    content,
    `<form method="post" action="${escape(action)}" novalidate data-puzzle="${escape(puzzle)}" data-failed="${escape(texts.failed)}"${
      // Without the script, the whole website has to go to the other page.
      after.type === 'page' ? ' target="_top"' : ''
    }>
<input type="hidden" name="_token" value="${escape(token)}" autocomplete="off">
<input type="hidden" name="_proof" autocomplete="off">
<div class="vf-more" aria-hidden="true"><label>URL <input name="contact-url" tabindex="-1" autocomplete="off"></label></div>
<div class="vf-wrong" role="alert" tabindex="-1" data-failed${failed ? ' autofocus' : ' hidden'}>${failed ? escape(texts.failed) : ''}</div>
${wrong || ''}
${
  // Without the script, all steps are below each other.
  isLong
    ? `<div class="vf-progress" tabindex="-1" data-text="${escape(texts.step)}" hidden><p></p><progress aria-hidden="true"></progress></div>`
    : ''
}
${drawSteps(blocks, form)}
<div class="vf-block vf-buttons">${
      isLong ? `<button type="button" class="vf-back" hidden>${escape(texts.back)}</button>` : ''
    }<button class="vf-send"${isLong ? ` data-next="${escape(texts.next)}"` : ''}>${escape(texts.submit)}</button></div>
</form>${drawSending(form)}`,
    form,
  );
}

/** Lies over the form while it is being sent. The script puts the text in it then, so it is read out. */
function drawSending({ content: { sending }, pictures }: Page) {
  const text = sending?.text?.trim();
  const picture = pictures.get(sending?.picture ?? '');
  if (!text && !picture) {
    return '';
  }
  const image =
    picture &&
    `<img src="${escape(picture.path)}" alt="" width="${picture.width}" height="${picture.height}">`;
  return `<div class="vf-sending"><div>${image ?? ''}<p role="status"${attribute('data-text', text)}></p></div></div>`;
}

/** What is around the questions. */
type Frame = Pick<Drawing, 'language' | 'look'>;

/** What someone reads after sending. */
export const drawDone = (content: FormContent, shown: Frame) =>
  drawPage(
    content,
    `<div class="vf-done" role="status" tabindex="-1" autofocus><p>${escape(content.after.text.trim())}</p></div>`,
    shown,
  );

/** In the preview, in the place of going to another page. */
export const drawLeaving = (link: string) => (content: FormContent, shown: Frame) => {
  const text = words[shown.language === 'nl' ? 'nl' : 'en'].leaving(link.trim());
  return drawDone({ ...content, after: { ...content.after, text } }, shown);
};

const words = {
  en: {
    ...{ title: 'This form is not available', text: 'It is not published, or it was deleted.' },
    refused: 'This website may not use the form',
    refusedText:
      'Whoever made the form chose which websites can use it, and this one is not there.',
    leaving: (link: string) => `Visitors now go to ${link || 'another page'}`,
  },
  nl: {
    ...{
      title: 'Dit formulier is er niet',
      text: 'Het is niet gepubliceerd, of het is verwijderd.',
    },
    refused: 'Deze website mag het formulier niet gebruiken',
    refusedText:
      'De maker van het formulier koos welke websites het kunnen gebruiken, en deze staat er niet bij.',
    leaving: (link: string) => `Bezoekers gaan nu naar ${link || 'een andere pagina'}`,
  },
};

/** For an address without a form that visitors can get. */
export function drawGone(language: string, isRefused = false) {
  const own = words[language === 'nl' ? 'nl' : 'en'];
  const [title, text] = isRefused ? [own.refused, own.refusedText] : [own.title, own.text];
  return page(
    { language: language === 'nl' ? 'nl' : 'en', direction: 'ltr', title, look: vocatorLook },
    `<div class="vf-done"><h1>${title}</h1><p>${text}</p></div>`,
  );
}

const drawPage = (content: FormContent, body: string, { language, look }: Frame) =>
  page(
    {
      language: languageOf(content) ?? language,
      direction: directionOf(content.blocks),
      title: headingOf(content),
      look,
    },
    body,
  );

const page = (
  {
    language,
    direction,
    title,
    look,
  }: {
    language: string;
    direction: string;
    title: string;
    look: FormLook | 'website';
  },
  body: string,
) => `<!doctype html>
<html lang="${escape(language)}" dir="${direction}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title>
<style>${stylesOf(look)}${look === 'website' ? plain : ''}body{margin:0}</style>
</head>
<body class="vocator-room">
<main class="vocator-form">${body}</main>
<script>${script}</script>
</body>
</html>
`;

/** Everything up to a step break is one step. The condition of the break is for the step after it. */
function drawSteps(blocks: FormBlock[], form: Page) {
  const steps: { checks?: Checks; blocks: FormBlock[] }[] = [{ blocks: [] }];
  for (const block of blocks) {
    if (block.type === 'step') {
      steps.push({ checks: form.checksOf(block), blocks: [] });
    } else {
      sure(steps.at(-1)).blocks.push(block);
    }
  }
  return steps
    .map(({ checks, blocks }) =>
      drawWhen(checks, 'vf-step', drawBlocks(blocks, { ...form, isConditional: Boolean(checks) })),
    )
    .join('\n');
}

/**
 * Something that is only there with certain answers. A fieldset can turn off every field in it at once,
 * so the browser does not send those. For a screen reader it is nothing, because it has no title.
 */
const drawWhen = (checks: Checks | undefined, name: string, html: string) =>
  `<fieldset role="none" class="${name}"${checks ? data('if', checks) : ''}>${html}</fieldset>`;

/** `isConditional` is whether something around these blocks has a condition. */
type Around = Page & { isConditional: boolean };

const drawBlocks = (blocks: FormBlock[], form: Around): string =>
  blocks
    .map((block) => {
      const checks = form.checksOf(block);
      const html = drawBlock(block, {
        ...form,
        isConditional: form.isConditional || Boolean(checks),
      });
      return checks ? drawWhen(checks, 'vf-when', html) : html;
    })
    .join('\n');

function drawBlock(block: FormBlock, form: Around): string {
  if (block.type === 'step') {
    return '';
  }
  if (block.type === 'section') {
    return drawBlocks(block.blocks, form);
  }
  if (block.type !== 'columns') {
    return drawLeaf(block, form);
  }
  const parts = block.columns.map(
    ({ width, blocks }) =>
      `<div data-share="${width}" style="--share:${width}">${drawBlocks(blocks, form)}</div>`,
  );
  return `<div class="vf-columns">${parts.join('')}</div>`;
}

function drawLeaf(block: FormLeaf, form: Around) {
  if (block.type === 'hidden') {
    const value = isAnswered(block, form)
      ? form.sent[block.name]?.[0]
      : (form.sent[block.name]?.[0] ?? block.default);
    return `<input type="hidden" name="${escape(block.name)}" value="${escape(value ?? '')}" autocomplete="off">`;
  }
  // Without its plugin, nobody can answer it.
  if (block.type === 'plugin' && !form.plugins.baseOf(block)) {
    return '';
  }
  return `<div class="vf-block">${drawInside(block, form)}</div>`;
}

/** Whether someone sent an answer to it, which can be empty. Then its default does not count. */
const isAnswered = ({ id }: Question, { isSent, seen }: Page) => isSent && seen.has(id);

function drawInside(block: Exclude<FormLeaf, { type: 'hidden' }>, form: Around) {
  if (block.type === 'heading') {
    return `<h${block.level}>${escape(block.text)}</h${block.level}>`;
  }
  if (block.type === 'paragraph') {
    return drawLines(block.lines);
  }
  if (block.type === 'image') {
    const picture = form.pictures.get(block.picture ?? '');
    if (!picture) {
      return '';
    }
    const { path, width, height } = picture;
    return `<img src="${escape(path)}" alt="${escape(block.alt ?? '')}" width="${width}" height="${height}">`;
  }
  return drawQuestion(block, form);
}

const drawLines = (lines: FormLine[]) =>
  lines
    .map(({ text }) => {
      const parts = text.map(({ text, bold, italic, underline, strike, link }) => {
        let html = escape(text);
        if (bold) {
          html = `<strong>${html}</strong>`;
        }
        if (italic) {
          html = `<em>${html}</em>`;
        }
        if (underline) {
          html = `<u>${html}</u>`;
        }
        if (strike) {
          html = `<s>${html}</s>`;
        }
        return link === undefined ? html : drawLink(link, html);
      });
      return `<p>${parts.join('')}</p>`;
    })
    .join('');

/** In a new tab, so nobody loses what they filled in. */
const drawLink = (link: string, html: string) =>
  `<a href="${escape(link.trim())}" target="_blank" rel="noopener">${html}</a>`;

/** What browsers and password managers can fill in, by the contact field. */
const known: Record<string, string> = {
  ...{ email: 'email', first_name: 'given-name', last_name: 'family-name', phone: 'tel' },
};
const knownByType: Partial<Record<Question['type'], string>> = {
  ...{ email: 'email', phone: 'tel', country: 'country', url: 'url' },
};

/** Kinds with several fields, which need a group with a title around them. */
const isGroup = ({ type }: Question) => ['radio', 'checkboxes', 'rating', 'plugin'].includes(type);

const idOf = ({ id }: { id: string }) => `q-${id}`;
/** Where the keyboard goes from the list with what is wrong. */
const firstField = (block: Question) =>
  isGroup(block) && block.type !== 'plugin' ? `${idOf(block)}-0` : idOf(block);

type Shown = Exclude<Question, { type: 'hidden' }>;

/**
 * One question with its title, help and error, in the element that a screen reader needs for it.
 */
function drawQuestion(block: Shown, form: Around) {
  const id = idOf(block);
  const error = form.errors.get(block.id);
  const isConsent = block.type === 'checkbox' || block.type === 'consent';
  // With a condition, it is only required when the script can hide it. The script says so then.
  const required = form.isConditional ? ' data-required' : ' required';
  const about = [block.help?.trim() && `${id}-help`, error && `${id}-error`]
    .filter(Boolean)
    .join(' ');
  const shared =
    attribute('aria-describedby', about) +
    (error ? ' aria-invalid="true"' : '') +
    // There is no such attribute for several boxes together.
    (block.required && block.type !== 'checkboxes' ? required : '');
  // Fields with `required` say so themselves.
  const star = block.required
    ? ` <span class="vf-star"${block.type === 'checkboxes' ? '' : ' aria-hidden="true"'}${form.isConditional ? ' hidden' : ''}>*</span>`
    : '';
  const title = `${escape(block.title)}${star}`;
  const end =
    (block.help?.trim() ? `<p class="vf-help" id="${id}-help">${escape(block.help)}</p>` : '') +
    (error ? `<p class="vf-error" id="${id}-error">${escape(error)}</p>` : '');
  if (isConsent) {
    const isOn = isAnswered(block, form)
      ? Boolean(form.sent[block.name]?.[0])
      : Boolean(block.checked);
    const link =
      block.type === 'consent' && block.linkText?.trim() && block.link
        ? ` ${drawLink(block.link, escape(block.linkText))}`
        : '';
    return `<div class="vf-tick"><input type="checkbox" id="${id}" name="${escape(block.name)}" value="yes"${isOn ? ' checked' : ''}${shared}><div><label for="${id}">${title}</label>${link}${end}</div></div>`;
  }
  const field = drawField(block, form, shared);
  return isGroup(block)
    ? `<fieldset${attribute('aria-describedby', about)}><legend class="vf-title">${title}</legend>${field}</fieldset>${end}`
    : `<label class="vf-title" for="${id}">${title}</label>${field}${end}`;
}

/** What is in the field at the start. */
function startOf(block: Shown, form: Page): string[] {
  const given = form.sent[block.name];
  if (isAnswered(block, form) || given?.length) {
    return given ?? [];
  }
  if (!('default' in block) || block.default === undefined) {
    return [];
  }
  return [block.default].flat().map(String);
}

/** Only the field of a question, with the answer that is there already. */
function drawField(block: Shown, form: Page, shared: string): string {
  const id = idOf(block);
  const start = startOf(block, form);
  const value = start[0] ?? '';
  const { texts } = form.content;
  const own = `id="${id}" name="${escape(block.name)}"`;
  const input = (type: string, more = '') =>
    `<input class="vf-field" type="${type}" ${own}${attribute('value', value)}${attribute(
      'autocomplete',
      known[block.field ?? ''] ?? knownByType[block.type],
    )}${'placeholder' in block ? attribute('placeholder', block.placeholder) : ''}${more}${shared}>`;
  const options = (list: { label: string; value: string }[], empty: string) =>
    `<select class="vf-field" ${own}${attribute('autocomplete', knownByType[block.type])}${shared}><option value="">${escape(empty)}</option>${list
      .map(
        (option) =>
          `<option value="${escape(option.value)}"${option.value === value ? ' selected' : ''}>${escape(option.label)}</option>`,
      )
      .join('')}</select>`;
  switch (block.type) {
    case 'text':
      return input('text');
    case 'long-text':
      // The first new line in a textarea does not count, so this one is extra.
      return `<textarea class="vf-field" ${own} rows="4"${attribute('placeholder', block.placeholder)}${shared}>\n${escape(value)}</textarea>`;
    case 'email':
      return input('email', ' dir="ltr"');
    case 'phone':
      return input('tel');
    case 'url':
      return input('url', ' dir="ltr"');
    case 'date':
      return input('date');
    case 'number':
      return input(
        'number',
        ` step="any"${attribute('min', block.least)}${attribute('max', block.most)}`,
      );
    case 'dropdown':
      return options(block.options, block.placeholder || texts.choose);
    case 'country': {
      const language = languageOf(form.content) ?? form.language;
      return options(countriesIn(language), texts.choose);
    }
    case 'radio':
    case 'checkboxes': {
      const type = block.type === 'radio' ? 'radio' : 'checkbox';
      return `<div class="vf-options">${block.options
        .map(
          (option, index) =>
            `<label class="vf-option"><input type="${type}" id="${id}-${index}" name="${escape(block.name)}" value="${escape(option.value)}"${start.includes(option.value) ? ' checked' : ''}${shared}><span>${escape(option.label)}</span></label>`,
        )
        .join('')}</div>`;
    }
    case 'rating':
      return `<div class="vf-stars">${Array.from({ length: block.most }, (_, index) => {
        const stars = index + 1;
        return `<label><input type="radio" id="${id}-${index}" name="${escape(block.name)}" value="${stars}"${value === String(stars) ? ' checked' : ''}${shared}><span class="vf-hidden">${stars} / ${block.most}</span>${star}</label>`;
      }).join('')}</div>`;
    case 'slider': {
      const { least, most, step } = block;
      const at = value || String(least);
      return `<output id="${id}-value" for="${id}" hidden>${escape(at)}</output><div class="vf-slider"><span aria-hidden="true">${least}</span><input type="range" ${own} min="${least}" max="${most}" step="${step}" value="${escape(at)}"${shared}><span aria-hidden="true">${most}</span></div>`;
    }
    case 'plugin':
      try {
        return form.plugins.draw(block, {
          ...{ id, name: escape(block.name), attributes: shared.trim() },
          ...{ sent: start, text: escape },
        });
      } catch (error) {
        console.error(`The question of the plugin ${block.plugin} could not be shown.`, error);
      }
  }
  return '';
}

const star =
  '<svg viewBox="0 0 256 256" aria-hidden="true"><path d="M128 24l32 66 72 10-52 51 13 72-65-34-65 34 13-72-52-51 72-10z"/></svg>';

const made = new Map<string, { label: string; value: string }[]>();
/** The countries by name. Making the list takes a moment, so it stays for the next visitor. */
function countriesIn(language: string) {
  let list = made.get(language);
  if (!list) {
    const names = new Intl.DisplayNames(language, { type: 'region' });
    list = countries
      .map((value) => ({ value, label: names.of(value) ?? value }))
      .sort((one, other) => one.label.localeCompare(other.label, language));
    made.set(language, list);
  }
  return list;
}
