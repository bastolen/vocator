import { GitBranchIcon, TrashIcon, WarningIcon } from '@phosphor-icons/react'
import { Button, cx, Dialog, Glyph, Notice, useLanguage, useWords } from '@vocator/ui-kit'
import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { isGoodCondition, subjectsBefore } from '../../../server/src/form-conditions.ts'
import type { FormBlock } from '../../../server/src/form-content.ts'
import {
  inputOf,
  isGroup,
  type Rule,
  type RuleGroup,
  type Subject,
} from '../../../server/src/rules.ts'
import { inOrder } from '../editor/tree.ts'
import { emailWords } from '../emails/words.ts'
import { focusOnWrong, isFinished, RuleEditor } from '../segments/rule-editor.tsx'
import { segmentWords } from '../segments/words.ts'
import { words } from '../words.ts'
import type { Conditional } from './blocks.ts'
import type { FormTools } from './form-block.tsx'
import { useNameOfKind, usePluginQuestions } from './plugin-questions.tsx'
import { useCountryName } from './use-country-name.ts'
import { useFormFields } from './use-form-fields.ts'
import { formWords } from './words.ts'

/** The questions before a block, which its condition can be about, in the words of whoever looks. */
function useSubjects(blocks: FormBlock[], id: string): Subject[] {
  const { find } = usePluginQuestions()
  const { countries } = useFormFields()
  const { locale, number } = useLanguage()
  const { blockAt } = useWords(emailWords)
  const countryName = useCountryName()
  const nameOfKind = useNameOfKind()
  const options = useMemo(
    () =>
      countries
        .map((value) => ({ value, label: countryName(value) }))
        .toSorted((one, other) => one.label.localeCompare(other.label, locale)),
    [countries, locale],
  )
  const all = inOrder(blocks)
  return subjectsBefore(blocks, id, (block) => find(block)?.base, options).map((subject) => {
    const index = all.findIndex(({ id }) => id === subject.on)
    // Nobody wrote its title yet.
    const title = subject.title.trim() || blockAt(nameOfKind(all[index]!), number(index + 1))
    return { ...subject, title }
  })
}

/** Says a condition as one sentence, such as "Country is one of Belgium and Age is more than 18". */
function useSayCondition(subjects: Subject[]) {
  const text = useWords(segmentWords)
  const own = useWords(formWords)
  const { locale, number, day } = useSaid()
  function ofRule({ on, is, value }: Rule) {
    const subject = subjects.find((subject) => subject.on === on)
    if (!subject) return own.goneQuestion
    const { kind, title, options } = subject
    const operator = text.operators.of[kind]?.[is] ?? text.operators.usual[is]
    const one = (part: unknown): string => {
      if (typeof part === 'boolean') return part ? text.yes : text.no
      if (typeof part === 'number') return number(part)
      if (kind === 'date') return day(String(part))
      const option = options.find(({ value }) => value === part)
      return `\u2068${option?.label ?? part}\u2069`
    }
    const input = inputOf(kind, is)
    const said =
      input === 'nothing'
        ? ''
        : input === 'list'
          ? new Intl.ListFormat(locale, { type: 'unit' }).format((value as string[]).map(one))
          : [value].flat().map(one).join(` ${text.and} `)
    return `\u2068${title}\u2069 ${operator} ${said}`.trim()
  }
  const ofGroup = ({ match, rules }: RuleGroup): string =>
    rules
      .map((item, index) => {
        const said = isGroup(item) ? `(${ofGroup(item)})` : ofRule(item)
        const join = index ? (match === 'all' ? text.and : own.or) : ''
        return [join, item.not && text.not, said].filter(Boolean).join(' ')
      })
      .join(' ')
  return ofGroup
}

function useSaid() {
  const { locale } = useLanguage()
  return {
    locale,
    number: (value: number) => value.toLocaleString(locale),
    day: (value: string) =>
      new Date(`${value}T00:00:00Z`).toLocaleDateString(locale, {
        ...{ dateStyle: 'medium', timeZone: 'UTC' },
      }),
  }
}

interface Props {
  block: Conditional
  tools: FormTools
}

/** Above a block on the form, so it is clear that not everyone gets it. */
export function ConditionLine({ block: { id, showIf }, tools }: Props) {
  const text = useWords(formWords)
  const subjects = useSubjects(tools.blocks, id)
  const say = useSayCondition(subjects)
  if (!showIf) return null
  return (
    <p
      dir={document.documentElement.dir}
      className="v-tools flex items-start gap-1.5 px-2.5 pt-2 text-small text-(--vf-muted)"
    >
      <Glyph icon={GitBranchIcon} size={14} className="mt-[3px] shrink-0" />
      <span className="line-clamp-2 min-w-0 wrap-anywhere">{text.shownIf(say(showIf))}</span>
    </p>
  )
}

/** In the settings of a block: when it is there. */
export function ConditionSettings({ block, tools }: Props) {
  const text = useWords(formWords)
  const [open, setOpen] = useState(false)
  const subjects = useSubjects(tools.blocks, block.id)
  const say = useSayCondition(subjects)
  const { showIf } = block
  const save = (rules?: RuleGroup) => {
    setOpen(false)
    tools.change({ ...block, showIf: rules?.rules.length ? rules : undefined }, '')
  }
  const isGood = !showIf || isGoodCondition(showIf, subjects)
  return (
    <div
      role="group"
      aria-label={text.condition}
      className={cx('flex flex-col items-start gap-2', 'border-t border-line pt-4 first:border-0 first:pt-0')}
    >
      <span aria-hidden className="text-[13.5px] leading-[18px] font-semibold">
        {text.condition}
      </span>
      <p className="text-small wrap-anywhere text-text-muted">
        {showIf
          ? text.shownIf(say(showIf))
          : subjects.length
            ? block.type === 'step'
              ? text.stepAlways
              : text.always
            : text.noQuestionBefore}
      </p>
      {!isGood && (
        <p className="flex items-start gap-1.5 text-small font-medium text-danger">
          <Glyph icon={WarningIcon} size={14} className="mt-[3px] shrink-0" />
          {text.badCondition}
        </p>
      )}
      {(showIf || subjects.length > 0) && (
        <Button
          type="button"
          kind="second"
          size="small"
          icon={GitBranchIcon}
          className="max-sm:h-11"
          onClick={() => setOpen(true)}
        >
          {showIf ? text.changeCondition : text.addCondition}
        </Button>
      )}
      {open &&
        createPortal(
          // Its keys are not for the form behind it.
          <div onKeyDown={(event) => event.stopPropagation()} className="contents">
            <Rules
              value={showIf}
              subjects={subjects}
              onClose={() => setOpen(false)}
              onSave={save}
            />
          </div>,
          document.body,
        )}
    </div>
  )
}

const none = { tags: [], owners: [], segments: [] }

/** Nothing changes on the form until the rules are finished. */
function Rules({
  value,
  subjects,
  onClose,
  onSave,
}: {
  value?: RuleGroup
  subjects: Subject[]
  onClose: () => void
  onSave: (rules?: RuleGroup) => void
}) {
  const text = useWords(formWords)
  const own = useWords(words)
  const { notFinishedTitle } = useWords(segmentWords)
  const [rules, setRules] = useState<RuleGroup>(
    value ?? { match: 'all', rules: [{ on: '', is: 'is' }] },
  )
  const [tried, setTried] = useState(false)
  function save() {
    if (isFinished(rules, subjects)) return onSave(rules)
    setTried(true)
    requestAnimationFrame(focusOnWrong)
  }
  return (
    <Dialog
      open
      width="wide"
      onClose={onClose}
      onSubmit={save}
      title={text.condition}
      intro={text.conditionText}
      actions={
        <>
          {value && (
            <Button
              type="button"
              kind="quiet"
              icon={TrashIcon}
              className="me-auto max-sm:me-0"
              onClick={() => onSave()}
            >
              {text.removeCondition}
            </Button>
          )}
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button>{own.save}</Button>
        </>
      }
    >
      <RuleEditor
        about={{ subjects, ...none }}
        goneText={text.goneQuestionText}
        tried={tried}
        value={rules}
        onChange={(rules) => {
          setRules(rules)
          setTried(false)
        }}
      />
      {tried && <Notice tone="bad" title={notFinishedTitle} />}
    </Dialog>
  )
}
