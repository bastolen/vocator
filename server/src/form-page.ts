import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  directionOf,
  headingOf,
  isQuestion,
  languageOf,
  type FormBlock,
  type FormContent,
  type FormLeaf,
  type FormLine,
  type Question,
} from './form-content.ts'
import type { Sent } from './form-answers.ts'
import type { PluginQuestions } from './form-questions.ts'
import { countries } from './fuzzy.ts'

/**
 * The page with a form, for visitors. It is plain HTML that works without JavaScript, because many
 * websites do not allow scripts. How it looks is the same as in `web/src/forms/question-look.tsx`.
 */

const read = (name: string) => readFileSync(join(import.meta.dirname, name), 'utf8')
const style = read('form-page.css')
const script = read('form-page.js')

/** What this page may do: load pictures of Vocator, run its own script, and send the form back. */
export function formHeaders(after?: FormContent['after']) {
  const page = after?.type === 'page' && URL.canParse(after.link) ? new URL(after.link).origin : ''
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
      'frame-ancestors *',
    ].join('; '),
    // Someone who goes back gets a new form, and not one that was sent already.
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex',
  }
}

const safe = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
/** Makes a text safe for in HTML, also in an attribute with quotes. */
export const escape = (text: string | number) =>
  String(text).replace(/[&<>"']/g, (sign) => safe[sign as keyof typeof safe])

/** An attribute with its value, or nothing when there is none. */
const attribute = (name: string, value?: string | number) =>
  value === undefined || value === '' ? '' : ` ${name}="${escape(value)}"`

export interface Picture {
  path: string
  width: number
  height: number
}

export interface Drawing {
  content: FormContent
  /** Where the form goes. */
  action: string
  /** Says when someone opened it. */
  token: string
  /** What the script has to solve. */
  puzzle: string
  plugins: PluginQuestions
  pictures: Map<string, Picture>
  /** What someone filled in before, or what the website filled in for them. */
  sent: Sent
  /** Whether they sent it. Then the defaults do not count any more. */
  isSent: boolean
  errors: Map<string, string>
  /** Whether something went wrong that is not about an answer. */
  failed?: boolean
  /** The language of the browser, for when the form has none. */
  language: string
}

export function drawForm(form: Drawing) {
  const { content, action, token, puzzle, errors, failed } = form
  const { blocks, texts, after } = content
  const titles = new Map(allQuestions(blocks).map((block) => [block.id, block]))
  const wrong =
    errors.size > 0 &&
    `<div class="wrong" role="alert" tabindex="-1" autofocus><strong>${escape(texts.wrong)}</strong><ul>${[
      ...errors,
    ]
      .map(([id, error]) => {
        const block = titles.get(id)!
        return `<li><a href="#${firstField(block)}">${escape(block.title)}</a>: ${escape(error)}</li>`
      })
      .join('')}</ul></div>`
  return drawPage(
    content,
    `<form method="post" action="${escape(action)}" novalidate data-puzzle="${escape(puzzle)}" data-failed="${escape(texts.failed)}"${
      // Without the script, the whole website has to go to the other page.
      after.type === 'page' ? ' target="_top"' : ''
    }>
<input type="hidden" name="_token" value="${escape(token)}" autocomplete="off">
<input type="hidden" name="_proof" autocomplete="off">
<div class="more" aria-hidden="true"><label>URL <input name="contact-url" tabindex="-1" autocomplete="off"></label></div>
<div class="wrong" role="alert" tabindex="-1" data-failed${failed ? ' autofocus' : ' hidden'}>${failed ? escape(texts.failed) : ''}</div>
${wrong || ''}
${drawBlocks(blocks, form)}
<div class="block"><button class="send">${escape(texts.submit)}</button></div>
</form>`,
    form.language,
  )
}

/** What someone reads after sending. */
export const drawDone = (content: FormContent, language: string) =>
  drawPage(
    content,
    `<div class="done" role="status" tabindex="-1" autofocus><p>${escape(content.after.text.trim())}</p></div>`,
    language,
  )

const words = {
  en: { title: 'This form is not available', text: 'It is not published, or it was deleted.' },
  nl: { title: 'Dit formulier is er niet', text: 'Het is niet gepubliceerd, of het is verwijderd.' },
}

/** For an address without a form that visitors can get. */
export function drawGone(language: string) {
  const { title, text } = words[language === 'nl' ? 'nl' : 'en']
  return page(
    { language: language === 'nl' ? 'nl' : 'en', direction: 'ltr', title },
    `<div class="done"><h1>${title}</h1><p>${text}</p></div>`,
  )
}

const drawPage = (content: FormContent, body: string, language: string) =>
  page(
    {
      language: languageOf(content) ?? language,
      direction: directionOf(content.blocks),
      title: headingOf(content),
    },
    body,
  )

const page = (
  { language, direction, title }: { language: string; direction: string; title: string },
  body: string,
) => `<!doctype html>
<html lang="${escape(language)}" dir="${direction}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title>
<style>${style}</style>
</head>
<body>
<main>${body}</main>
<script>${script}</script>
</body>
</html>
`

const allQuestions = (blocks: FormBlock[]): Question[] =>
  blocks.flatMap((block) =>
    block.type === 'columns'
      ? block.columns.flatMap(({ blocks }) => blocks.filter(isQuestion))
      : isQuestion(block)
        ? [block]
        : [],
  )

const drawBlocks = (blocks: FormBlock[], form: Drawing): string =>
  blocks
    .map((block) => {
      if (block.type !== 'columns') return drawLeaf(block, form)
      const parts = block.columns.map(
        ({ width, blocks }) => `<div style="--share:${width}">${drawBlocks(blocks, form)}</div>`,
      )
      return `<div class="columns">${parts.join('')}</div>`
    })
    .join('\n')

function drawLeaf(block: FormLeaf, form: Drawing) {
  if (block.type === 'hidden') {
    const value = form.isSent
      ? form.sent[block.name]?.[0]
      : (form.sent[block.name]?.[0] ?? block.default)
    return `<input type="hidden" name="${escape(block.name)}" value="${escape(value ?? '')}" autocomplete="off">`
  }
  // Without its plugin, nobody can answer it.
  if (block.type === 'plugin' && !form.plugins.baseOf(block)) return ''
  return `<div class="block">${drawInside(block, form)}</div>`
}

function drawInside(block: Exclude<FormLeaf, { type: 'hidden' }>, form: Drawing) {
  if (block.type === 'heading') return `<h${block.level}>${escape(block.text)}</h${block.level}>`
  if (block.type === 'paragraph') return drawLines(block.lines)
  if (block.type === 'image') {
    const picture = form.pictures.get(block.picture ?? '')
    if (!picture) return ''
    const { path, width, height } = picture
    return `<img src="${escape(path)}" alt="${escape(block.alt ?? '')}" width="${width}" height="${height}">`
  }
  return drawQuestion(block, form)
}

const drawLines = (lines: FormLine[]) =>
  lines
    .map(({ text }) => {
      const parts = text.map(({ text, bold, italic, underline, strike, link }) => {
        let html = escape(text)
        if (bold) html = `<strong>${html}</strong>`
        if (italic) html = `<em>${html}</em>`
        if (underline) html = `<u>${html}</u>`
        if (strike) html = `<s>${html}</s>`
        return link === undefined ? html : drawLink(link, html)
      })
      return `<p>${parts.join('')}</p>`
    })
    .join('')

/** In a new tab, so nobody loses what they filled in. */
const drawLink = (link: string, html: string) =>
  `<a href="${escape(link.trim())}" target="_blank" rel="noopener">${html}</a>`

/** What browsers and password managers can fill in, by the contact field. */
const known: Record<string, string> = {
  ...{ email: 'email', first_name: 'given-name', last_name: 'family-name', phone: 'tel' },
}
const knownByType: Partial<Record<Question['type'], string>> = {
  ...{ email: 'email', phone: 'tel', country: 'country', url: 'url' },
}

/** Kinds with several fields, which need a group with a title around them. */
const isGroup = ({ type }: Question) => ['radio', 'checkboxes', 'rating', 'plugin'].includes(type)

const idOf = ({ id }: { id: string }) => `q-${id}`
/** Where the keyboard goes from the list with what is wrong. */
const firstField = (block: Question) =>
  isGroup(block) && block.type !== 'plugin' ? `${idOf(block)}-0` : idOf(block)

type Shown = Exclude<Question, { type: 'hidden' }>

function drawQuestion(block: Shown, form: Drawing) {
  const id = idOf(block)
  const error = form.errors.get(block.id)
  const isConsent = block.type === 'checkbox' || block.type === 'consent'
  const about = [block.help?.trim() && `${id}-help`, error && `${id}-error`].filter(Boolean).join(' ')
  const shared =
    attribute('aria-describedby', about) +
    (error ? ' aria-invalid="true"' : '') +
    // There is no such attribute for several boxes together.
    (block.required && block.type !== 'checkboxes' ? ' required' : '')
  // Fields with `required` say so themselves.
  const star = block.required
    ? ` <span class="star"${block.type === 'checkboxes' ? '' : ' aria-hidden="true"'}>*</span>`
    : ''
  const title = `${escape(block.title)}${star}`
  const end =
    (block.help?.trim() ? `<p class="help" id="${id}-help">${escape(block.help)}</p>` : '') +
    (error ? `<p class="error" id="${id}-error">${escape(error)}</p>` : '')
  if (isConsent) {
    const isOn = form.isSent
      ? Boolean(form.sent[block.name]?.[0])
      : Boolean(block.checked)
    const link =
      block.type === 'consent' && block.linkText?.trim() && block.link
        ? ` ${drawLink(block.link, escape(block.linkText))}`
        : ''
    return `<div class="tick"><input type="checkbox" id="${id}" name="${escape(block.name)}" value="yes"${isOn ? ' checked' : ''}${shared}><div><label for="${id}">${title}</label>${link}${end}</div></div>`
  }
  const field = drawField(block, form, shared)
  return isGroup(block)
    ? `<fieldset${attribute('aria-describedby', about)}><legend class="title">${title}</legend>${field}</fieldset>${end}`
    : `<label class="title" for="${id}">${title}</label>${field}${end}`
}

/** What is in the field at the start. */
function startOf(block: Shown, { sent, isSent }: Drawing): string[] {
  const given = sent[block.name]
  if (isSent || given?.length) return given ?? []
  if (!('default' in block) || block.default === undefined) return []
  return [block.default].flat().map(String)
}

function drawField(block: Shown, form: Drawing, shared: string): string {
  const id = idOf(block)
  const start = startOf(block, form)
  const value = start[0] ?? ''
  const { texts } = form.content
  const own = `id="${id}" name="${escape(block.name)}"`
  const input = (type: string, more = '') =>
    `<input class="field" type="${type}" ${own}${attribute('value', value)}${attribute(
      'autocomplete',
      known[block.field ?? ''] ?? knownByType[block.type],
    )}${'placeholder' in block ? attribute('placeholder', block.placeholder) : ''}${more}${shared}>`
  const options = (list: { label: string; value: string }[], empty: string) =>
    `<select class="field" ${own}${attribute('autocomplete', knownByType[block.type])}${shared}><option value="">${escape(empty)}</option>${list
      .map(
        (option) =>
          `<option value="${escape(option.value)}"${option.value === value ? ' selected' : ''}>${escape(option.label)}</option>`,
      )
      .join('')}</select>`
  switch (block.type) {
    case 'text':
      return input('text')
    case 'long-text':
      // The first new line in a textarea does not count, so this one is extra.
      return `<textarea class="field" ${own} rows="4"${attribute('placeholder', block.placeholder)}${shared}>\n${escape(value)}</textarea>`
    case 'email':
      return input('email', ' dir="ltr"')
    case 'phone':
      return input('tel')
    case 'url':
      return input('url', ' dir="ltr"')
    case 'date':
      return input('date')
    case 'number':
      return input(
        'number',
        ` step="any"${attribute('min', block.least)}${attribute('max', block.most)}`,
      )
    case 'dropdown':
      return options(block.options, block.placeholder || texts.choose)
    case 'country': {
      const language = languageOf(form.content) ?? form.language
      return options(countriesIn(language), texts.choose)
    }
    case 'radio':
    case 'checkboxes': {
      const type = block.type === 'radio' ? 'radio' : 'checkbox'
      return `<div class="options">${block.options
        .map(
          (option, index) =>
            `<label class="option"><input type="${type}" id="${id}-${index}" name="${escape(block.name)}" value="${escape(option.value)}"${start.includes(option.value) ? ' checked' : ''}${shared}><span>${escape(option.label)}</span></label>`,
        )
        .join('')}</div>`
    }
    case 'rating':
      return `<div class="stars">${Array.from({ length: block.most }, (_, index) => {
        const stars = index + 1
        return `<label><input type="radio" id="${id}-${index}" name="${escape(block.name)}" value="${stars}"${value === String(stars) ? ' checked' : ''}${shared}><span class="hidden">${stars} / ${block.most}</span>${star}</label>`
      }).join('')}</div>`
    case 'slider': {
      const { least, most, step } = block
      const at = value || String(least)
      return `<output id="${id}-value" for="${id}" hidden>${escape(at)}</output><div class="slider"><span aria-hidden="true">${least}</span><input type="range" ${own} min="${least}" max="${most}" step="${step}" value="${escape(at)}"${shared}><span aria-hidden="true">${most}</span></div>`
    }
    case 'plugin':
      try {
        return form.plugins.draw(block, {
          ...{ id, name: escape(block.name), attributes: shared.trim() },
          ...{ sent: start, text: escape },
        })
      } catch (error) {
        console.error(`The question of the plugin ${block.plugin} could not be shown.`, error)
      }
  }
  return ''
}

const star =
  '<svg viewBox="0 0 256 256" aria-hidden="true"><path d="M128 24l32 66 72 10-52 51 13 72-65-34-65 34 13-72-52-51 72-10z"/></svg>'

const made = new Map<string, { label: string; value: string }[]>()
/** The countries by name. Making the list takes a moment, so it stays for the next visitor. */
function countriesIn(language: string) {
  let list = made.get(language)
  if (!list) {
    const names = new Intl.DisplayNames(language, { type: 'region' })
    list = countries
      .map((value) => ({ value, label: names.of(value) ?? value }))
      .sort((one, other) => one.label.localeCompare(other.label, language))
    made.set(language, list)
  }
  return list
}
