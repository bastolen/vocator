import type { FieldType, Option } from '../../../server/src/field-types.ts'
import {
  formLeaves,
  freeName,
  hasOptions,
  isQuestion,
  questionsIn,
  ratingStars,
  type FormBlock,
  type FormColumns,
  type FormLeaf,
  type PluginQuestion,
  type Question,
  type WithOptions,
} from '../../../server/src/form-content.ts'
import type { FormWords } from './words.ts'

/** The blocks of a form: what someone can add, and what a new one starts with. */

export type FormKind = FormBlock['type']
/** A question that a plugin can add, with the settings it starts with. */
export type PluginKind = Pick<
  PluginQuestion,
  'plugin' | 'question' | 'kind' | 'pluginName' | 'settings'
> & { base: FieldType }
/** Everything that someone can add. */
export type FormAdded = Exclude<FormKind, 'plugin'> | PluginKind

/** The kinds of Vocator itself, with what belongs together in one group. */
export const kindGroups = [
  {
    group: 'questions',
    kinds: ['text', 'long-text', 'email', 'phone', 'number', 'url', 'date', 'country'],
  },
  {
    group: 'choices',
    kinds: ['dropdown', 'radio', 'checkboxes', 'checkbox', 'consent', 'rating', 'slider'],
  },
  { group: 'layout', kinds: ['heading', 'paragraph', 'image', 'columns'] },
  { group: 'other', kinds: ['hidden'] },
] as const satisfies { group: string; kinds: Exclude<FormKind, 'plugin'>[] }[]

export const isColumns = (block: FormBlock): block is FormColumns => block.type === 'columns'

const namesIn = (blocks: FormBlock[], without?: string) =>
  new Set(questionsIn(blocks).flatMap(({ id, name }) => (id === without ? [] : [name])))

/** The name for a title, that no other question has. Without a title there is none yet. */
export const nameFor = (title: string, blocks: FormBlock[], id?: string) =>
  title.trim() ? freeName(title, namesIn(blocks, id)) : ''

/** Another title, and the name that goes along as long as nobody chose another one. */
export function withTitle(
  block: Question,
  title: string,
  blocks: FormBlock[],
  isFixed: boolean,
): Question {
  const follows = !block.name || block.name === nameFor(block.title, blocks, block.id)
  const name = follows && !isFixed ? nameFor(title, blocks, block.id) : block.name
  return { ...block, title, name }
}

/** Fills a field of every contact, unless another question does that already. */
const mapped = (field: 'email' | 'phone', blocks: FormBlock[]) =>
  questionsIn(blocks).some((block) => block.field === field) ? {} : { field }

export function newBlock(
  type: FormAdded,
  id: string,
  blocks: FormBlock[],
  { start }: FormWords,
): FormBlock {
  const titled = (title: string) => ({ id, title, name: nameFor(title, blocks) })
  if (typeof type !== 'string') {
    const { base: _, settings, ...kind } = type
    return { ...titled(''), ...kind, type: 'plugin', settings: structuredClone(settings) }
  }
  switch (type) {
    case 'heading':
      return { id, type, text: '', level: 2 }
    case 'paragraph':
      return { id, type, lines: [{ text: [] }] }
    case 'image':
      return { id, type }
    case 'columns':
      return { id, type, columns: [1, 1].map((width) => ({ width, blocks: [] })) }
    case 'email':
    case 'phone':
      return { ...titled(start[type]), type, ...mapped(type, blocks) }
    case 'country':
      return { ...titled(start.country), type }
    case 'consent':
      return { ...titled(start.consent), type }
    case 'dropdown':
    case 'radio':
    case 'checkboxes': {
      const options = ['1', '2'].map((place) => start.option(place))
      return { ...titled(''), type, options: options.map((label) => ({ label, value: label })) }
    }
    case 'rating':
      return { ...titled(''), type, most: ratingStars.standard }
    case 'slider':
      return { ...titled(''), type, least: 0, most: 10, step: 1 }
    default:
      return { ...titled(''), type }
  }
}

/** The same again. Two questions cannot have one name or fill one contact field. */
export function duplicate(block: FormBlock, blocks: FormBlock[], newId: () => string): FormBlock {
  const taken = namesIn(blocks)
  const copy = (leaf: FormLeaf): FormLeaf => {
    const next = { ...structuredClone(leaf), id: newId() }
    if (!isQuestion(next)) return next
    delete next.field
    if (next.name) next.name = freeName(next.name, taken)
    taken.add(next.name)
    return next
  }
  if (!isColumns(block)) return copy(block)
  const columns = block.columns.map((column) => ({ ...column, blocks: column.blocks.map(copy) }))
  return { ...block, id: newId(), columns }
}

/** The words of someone in a form, to find out in which direction it reads. */
export const wordsIn = (blocks: FormBlock[]) =>
  formLeaves(blocks)
    .flatMap((block) => {
      if (block.type === 'heading') return [block.text]
      if (block.type === 'paragraph') {
        return block.lines.flatMap(({ text }) => text.map(({ text }) => text))
      }
      if (block.type === 'image') return []
      return [block.title, ...(hasOptions(block) ? block.options.map(({ label }) => label) : [])]
    })
    .join('')

/** The default goes along when the value of an option changes or goes away. */
const withDefault = <B extends WithOptions>(block: B, from: string, to?: string): B => {
  if (block.type !== 'checkboxes') {
    return block.default === from ? { ...block, default: to || undefined } : block
  }
  const chosen = block.default?.flatMap((value) => (value === from ? (to ? [to] : []) : [value]))
  return { ...block, default: chosen?.length ? chosen : undefined }
}

/**
 * Another label or value. The value follows the label while they are the same, unless it is `kept`:
 * something else already knows that value, such as the contact field.
 */
export function changeOption(
  block: WithOptions,
  index: number,
  change: Partial<Option>,
  isKept: (value: string) => boolean,
): WithOptions {
  const old = block.options[index]!
  const follows = change.label !== undefined && old.value === old.label && !isKept(old.value)
  const next = { ...old, ...change, ...(follows && { value: change.label! }) }
  const options = block.options.map((option, at) => (at === index ? next : option))
  // Of two options with the same value, the default is still the other one.
  const isAlone = block.options.filter(({ value }) => value === old.value).length === 1
  const changed = { ...block, options }
  return isAlone && next.value !== old.value ? withDefault(changed, old.value, next.value) : changed
}

export function removeOption(block: WithOptions, index: number): WithOptions {
  const { value } = block.options[index]!
  const options = block.options.filter((_, at) => at !== index)
  const changed = { ...block, options }
  return options.some((option) => option.value === value) ? changed : withDefault(changed, value)
}

/** Other options at once. A default that is not one of them goes away. */
export const setOptions = (block: WithOptions, options: Option[]): WithOptions =>
  block.options
    .filter(({ value }) => !options.some((option) => option.value === value))
    .reduce((changed, { value }) => withDefault(changed, value), { ...block, options })

/** Once the form was published, the questions in it keep their names. */
export const keepNames = (blocks: FormBlock[], published: ReadonlyMap<string, Question>) => {
  const keep = <B extends FormBlock>(block: B): B => {
    const name = isQuestion(block) && published.get(block.id)?.name
    return name && (block as Question).name !== name ? { ...block, name } : block
  }
  return blocks.map((block) =>
    isColumns(block)
      ? {
          ...block,
          columns: block.columns.map((column) => ({ ...column, blocks: column.blocks.map(keep) })),
        }
      : keep(block),
  )
}
