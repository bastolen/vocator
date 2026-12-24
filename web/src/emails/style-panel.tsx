import {
  ColorField,
  More,
  OptionGroup,
  Stack,
  useLanguage,
  useWords,
  type GroupOption,
} from '@vocator/ui-kit'
import { useState, type ReactNode } from 'react'
import type { Block, EmailStyle } from '../../../server/src/email-content.ts'
import {
  colourOf,
  contrast,
  originOf,
  resolve,
  resolveEmail,
  type Final,
  type Group,
  type Style,
  type Styled,
} from '../../../server/src/email-style.ts'
import type { Look } from './look.ts'
import { styleWords } from './style-words.ts'

/** What someone can choose. */
type Key = keyof typeof styleWords.en.options
type Title = 'color'
/** Where an option is: always there, in the menu with three dots, or under Advanced. */
type Where = 'first' | 'menu' | 'advanced'
type Options = Partial<Record<Title, Partial<Record<Key, Where>>>>

const words: Options = { color: { color: 'first', background: 'first', linkColor: 'menu' } }

/** The options of each kind of block. A kind that is not in here has none. */
const optionsOf: Record<string, Options> = {
  text: words,
  quote: words,
  list: words,
  heading: { color: { color: 'first', background: 'menu' } },
  button: { color: { color: 'first', background: 'first', containerBackground: 'advanced' } },
  line: { color: { background: 'advanced' } },
  columns: words,
  column: words,
}

const titles: Title[] = ['color']

/** The colours of a theme, in the language of the screen. */
function useThemeColors(look: Look) {
  const { language } = useLanguage()
  return look.colors.map(({ key, name, names, value }) => ({
    ...{ key, value },
    name: names?.[language] ?? name,
  }))
}

/** A value as a colour of the theme, when it is one, so people see its name. */
function named(look: Look, value: string | undefined, use: 'words' | 'behind') {
  const same = look.colors.filter((color) => color.value === value).map(({ key }) => key)
  // Two colours of a theme can be the same, so take the one that is meant for this.
  const usual = { words: ['text'], behind: ['content', 'background'] }[use]
  return usual.find((key) => same.includes(key)) ?? same[0] ?? value
}
const useOf = (key: string) => (/background/i.test(key) ? 'behind' : 'words')

/** The style of a block or a column: what someone can choose, and what applies now. */
export function StylePanel({
  id,
  styled,
  look,
  email,
  groups,
  onChange,
}: {
  /** Of what this is about. The options that someone opened are of this one only. */
  id: string
  styled: Styled
  look: Look
  email?: EmailStyle
  groups: Group[]
  /** `what` is what changed, so typing in one field is one step for Undo. */
  onChange: (change: Partial<Style>, what: string) => void
}) {
  const text = useWords(styleWords)
  const colors = useThemeColors(look)
  const options = optionsOf[styled.type]
  if (!options) return null
  const chosen: Style = styled.style ?? {}
  const now = resolve(look, email, groups, styled)
  const behind = behindOf(look, email, groups, now)

  const from = (key: Key) => {
    if (chosen[key] !== undefined) return undefined
    const origin = originOf(look, email, groups, styled, key)
    return origin === 'theme' || origin === 'block' ? undefined : text.from[origin]
  }
  const field = (key: Key): ReactNode => {
    const label = labelOf(key)
    const hint = from(key)
    const set = (value: unknown) => onChange({ [key]: value } as Partial<Style>, key)
    switch (key) {
      case 'color':
      case 'linkColor':
      case 'background':
      case 'containerBackground':
        return (
          <ColorField
            {...{ label, hint, colors }}
            value={chosen[key]}
            inherited={named(look, now[key], useOf(key))}
            warning={
              key === 'color' || (key === 'linkColor' && now.linkColor)
                ? warn(now[key]!, behind, now)
                : undefined
            }
            onChange={set}
          />
        )
    }
  }

  const isButton = styled.type === 'button'
  const labelOf = (key: Key): string => {
    if (key === 'background' && isButton) return text.buttonColor
    return text.options[key]
  }
  const large = (size: Final) => size.fontSize >= 24 || (size.bold && size.fontSize >= 18.66)
  const warn = (color: string, on: string | undefined, final: Final) =>
    on && contrast(color, on) < (large(final) ? 3 : 4.5) ? text.hardToRead : undefined

  const groupOf = (title: Title, advanced: boolean) => {
    const all = Object.entries(options[title] ?? {}).filter(
      ([, where]) => where && (where === 'advanced') === advanced,
    ) as [Key, Where][]
    if (!all.length) return null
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
    )
  }
  const advanced = titles.map((title) => groupOf(title, true)).filter(Boolean)
  const usesAdvanced = titles.some((title) =>
    Object.entries(options[title] ?? {}).some(
      ([key, where]) => where === 'advanced' && chosen[key as Key] !== undefined,
    ),
  )
  return (
    <Stack>
      {titles.map((title) => groupOf(title, false))}
      {advanced.length > 0 && (
        <Advanced key={id} open={usesAdvanced}>
          {advanced}
        </Advanced>
      )}
    </Stack>
  )
}

/** What the text is on. Nothing when that is not a colour. */
function behindOf(look: Look, email: EmailStyle | undefined, groups: Group[], now: Final) {
  if (now.background) return now.background
  const around = groups.findLast(({ style }) => style?.background)?.style?.background
  return colourOf(look, around) ?? resolveEmail(look, email).contentBackground
}

/** Closed until someone opens it, or when something in it was used already. */
function Advanced({ open, children }: { open: boolean; children: ReactNode }) {
  const text = useWords(styleWords)
  // It does not close or open by itself while someone is busy in it.
  const [first] = useState(open)
  return (
    <More title={text.advanced} open={first} flush>
      <Stack>{children}</Stack>
    </More>
  )
}

/** Whether a block has options for its look. */
export const hasStyle = ({ type }: Block) => type in optionsOf
