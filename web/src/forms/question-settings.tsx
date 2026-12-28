import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  DotsThreeIcon,
  PlusIcon,
  TrashIcon,
  WarningIcon,
} from '@phosphor-icons/react'
import {
  Button,
  ChoiceField,
  ChoicesField,
  cx,
  DateField,
  Field,
  Glyph,
  IconButton,
  Menu,
  Notice,
  NumberField,
  SelectField,
  Stack,
  Switch,
  TextArea,
  useLanguage,
  useWords,
} from '@vocator/ui-kit'
import { useState } from 'react'
import { FieldName } from '../../../server/src/field-types.ts'
import {
  fillable,
  formLimits,
  hasOptions,
  questionsIn,
  ratingStars,
  unknownOptions,
  type Question,
  type WithOptions,
} from '../../../server/src/form-content.ts'
import { ErrorBoundary } from '../error-boundary.tsx'
import { changeOption, removeOption, setOptions } from './blocks.ts'
import type { FormTools } from './form-block.tsx'
import { MoreDialog } from './more-dialog.tsx'
import { OptionsSummary } from './options.tsx'
import { usePluginQuestions } from './plugin-questions.tsx'
import { useCountryName } from './use-country-name.ts'
import { useFormFields, type ShownField } from './use-form-fields.ts'
import { formWords } from './words.ts'

interface Props<B extends Question = Question> {
  block: B
  tools: FormTools
}

/** Everything about a question that is not on the form itself. */
export function QuestionSettings({ block, tools }: Props) {
  const text = useWords(formWords)
  // One step for Undo while someone types in the same field.
  const change = (next: Partial<Question>) =>
    tools.change({ ...block, ...next } as Question, `${block.id} ${Object.keys(next)}`)
  const isHidden = block.type === 'hidden'
  return (
    <Stack>
      {!isHidden && (
        <Switch
          label={text.required}
          hint={block.type === 'consent' ? text.requiredConsent : undefined}
          on={Boolean(block.required)}
          onChange={(on) => change({ required: on || undefined })}
        />
      )}
      {hasOptions(block) && <OptionsSummary block={block} tools={tools} />}
      {!hasLimits(block) && <Kind block={block} tools={tools} />}
      <FieldChoice block={block} tools={tools} />
      {!isHidden && (
        <TextArea
          label={text.help}
          hint={text.helpHint}
          rows={2}
          maxLength={1000}
          value={block.help ?? ''}
          onChange={({ target }) => change({ help: target.value || undefined })}
        />
      )}
      {'placeholder' in block || hasPlaceholder(block) ? (
        <Field
          label={text.placeholder}
          autoComplete="off"
          maxLength={200}
          value={(block as { placeholder?: string }).placeholder ?? ''}
          onChange={({ target }) =>
            change({ placeholder: target.value || undefined } as Partial<Question>)
          }
        />
      ) : null}
      <Default block={block} tools={tools} />
      {/* The name is what a hidden field is about, and there is little else. */}
      {isHidden ? (
        <Name block={block} tools={tools} />
      ) : (
        <MoreDialog
          about={text.nameIs(`\u2068${block.name}\u2069`)}
          button={text.moreSettings}
          intro={text.editOptionsText}
        >
          {hasLimits(block) && <Kind block={block} tools={tools} />}
          <TextArea
            label={text.error}
            hint={text.errorHint}
            rows={2}
            maxLength={500}
            value={block.error ?? ''}
            onChange={({ target }) => change({ error: target.value || undefined })}
          />
          <Name block={block} tools={tools} />
        </MoreDialog>
      )}
    </Stack>
  )
}

const hasPlaceholder = ({ type }: Question) =>
  ['text', 'long-text', 'email', 'phone', 'number', 'url', 'dropdown'].includes(type)

/** Of these kinds, only limits are left, and most forms do without. */
const hasLimits = ({ type }: Question) =>
  ['text', 'long-text', 'number', 'slider'].includes(type)

/** What only this kind of question has. */
function Kind({ block, tools }: Props) {
  const text = useWords(formWords)
  const { number } = useLanguage()
  const known = usePluginQuestions().find
  const save = (next: Question, what: string) => tools.change(next, `${block.id} ${what}`)
  switch (block.type) {
    case 'text':
    case 'long-text':
      return (
        <NumberSetting
          label={text.maxLength}
          unit={text.characters}
          bad={text.badLength}
          fits={(value) =>
            Number.isInteger(value) && value >= 1 && value <= formLimits.length
          }
          value={block.maxLength}
          onChange={(maxLength) => save({ ...block, maxLength }, 'length')}
        />
      )
    case 'number':
      return (
        <>
          <NumberSetting
            label={text.least}
            value={block.least}
            onChange={(least) => save({ ...block, least }, 'least')}
          />
          <NumberSetting
            label={text.most}
            value={block.most}
            onChange={(most) => save({ ...block, most }, 'most')}
          />
        </>
      )
    case 'slider':
      return (
        <>
          {(['least', 'most', 'step'] as const).map((key) => (
            <NumberSetting
              key={key}
              isNeeded
              label={text[key]}
              fits={key === 'step' ? (value) => value > 0 : undefined}
              value={block[key]}
              onChange={(value) => save({ ...block, [key]: value }, key)}
            />
          ))}
        </>
      )
    case 'rating': {
      const { least, most } = ratingStars
      const counts = Array.from({ length: most - least + 1 }, (_, index) => least + index)
      return (
        <SelectField
          label={text.starCount}
          options={counts.map((count) => ({ value: String(count), label: number(count) }))}
          value={String(block.most)}
          onChange={(count) => {
            const most = Number(count)
            const tooHigh = block.default !== undefined && block.default > most
            save({ ...block, most, ...(tooHigh && { default: most }) }, '')
          }}
        />
      )
    }
    case 'consent':
      return (
        <>
          <Field
            label={text.linkText}
            hint={text.linkTextHint}
            autoComplete="off"
            maxLength={200}
            value={block.linkText ?? ''}
            onChange={({ target }) =>
              save({ ...block, linkText: target.value || undefined }, 'link text')
            }
          />
          <Field
            label={text.linkUrl}
            dir="ltr"
            inputMode="url"
            autoComplete="off"
            maxLength={2000}
            value={block.link ?? ''}
            onChange={({ target }) => save({ ...block, link: target.value || undefined }, 'link')}
          />
        </>
      )
    case 'plugin': {
      const { screen, pluginName } = known(block) ?? {}
      const name = pluginName ?? (block.pluginName || block.plugin)
      if (!screen?.Settings) return null
      const { Settings } = screen
      return (
        <ErrorBoundary retryOn={block.settings} instead={<p>{text.pluginFailed(name)}</p>}>
          <Settings
            settings={block.settings}
            onChange={(change) =>
              save(
                { ...block, settings: { ...block.settings, ...(change as object) } },
                `settings ${Object.keys(change)}`,
              )
            }
          />
        </ErrorBoundary>
      )
    }
    default:
      return null
  }
}

/** What someone finds filled in already. */
function Default({ block, tools }: Props) {
  const text = useWords(formWords)
  const { locale } = useLanguage()
  const { countries } = useFormFields()
  const countryName = useCountryName()
  const save = (value: unknown) =>
    tools.change({ ...block, default: value } as Question, `${block.id} default`)
  switch (block.type) {
    case 'plugin':
      return null
    case 'checkbox':
    case 'consent':
      return (
        <>
          <Switch
            label={text.checked}
            on={Boolean(block.checked)}
            onChange={(on) => tools.change({ ...block, checked: on || undefined }, '')}
          />
          {block.type === 'consent' && block.checked && (
            <Notice tone="wait">
              {text.consentChecked} {block.marketing && text.marketingChecked}
            </Notice>
          )}
        </>
      )
    case 'number':
    case 'slider':
    case 'rating':
      return (
        <NumberSetting
          label={text.default}
          fits={block.type === 'rating' ? (value) => Number.isInteger(value) : undefined}
          value={block.default}
          onChange={save}
        />
      )
    case 'date':
      return (
        <DateField
          canClear
          anyYear
          label={text.default}
          value={block.default ?? ''}
          onChange={(day) => save(day || undefined)}
        />
      )
    case 'country':
      return (
        <ChoiceField
          label={text.default}
          options={[
            { value: '', label: text.noDefault },
            ...countries
              .map((code) => ({ value: code, label: countryName(code) }))
              .toSorted((one, other) => one.label.localeCompare(other.label, locale)),
          ]}
          value={block.default ?? ''}
          onChange={(code) => save(code || undefined)}
        />
      )
    case 'dropdown':
    case 'radio':
    case 'checkboxes': {
      // An option without a value cannot be chosen, and two with the same value are one choice.
      const options = [...new Map(block.options.map((option) => [option.value, option])).values()]
        .filter(({ value }) => value)
        .map(({ value, label }) => ({ value, label: label || value }))
      if (block.type === 'checkboxes') {
        return (
          <ChoicesField
            label={text.default}
            placeholder={text.noDefault}
            options={options}
            values={block.default ?? []}
            onChange={(values) => save(values.length ? values : undefined)}
          />
        )
      }
      return (
        <ChoiceField
          label={text.default}
          options={[{ value: '', label: text.noDefault }, ...options]}
          value={block.default ?? ''}
          onChange={(value) => save(value || undefined)}
        />
      )
    }
    case 'long-text':
      return (
        <TextArea
          label={text.default}
          rows={3}
          maxLength={10_000}
          value={block.default ?? ''}
          onChange={({ target }) => save(target.value || undefined)}
        />
      )
    default:
      return (
        <Field
          label={text.default}
          autoComplete="off"
          maxLength={10_000}
          value={block.default ?? ''}
          onChange={({ target }) => save(target.value || undefined)}
        />
      )
  }
}

/** In the list of contact fields. No field can have this name. */
const marketing = '*marketing'

/** Which contact field gets the answer. Only the fields that can hold it. */
function FieldChoice({ block, tools }: Props) {
  const text = useWords(formWords)
  const { fields } = useFormFields()
  const known = usePluginQuestions().find
  const types = fillable(block, block.type === 'plugin' ? known(block)?.base : undefined)
  const chosen = fields.find(({ name }) => name === block.field)
  const taken = new Set(
    questionsIn(tools.blocks).flatMap(({ id, field }) => (field && id !== block.id ? [field] : [])),
  )
  const options = fields
    .filter(({ type }) => types.includes(type))
    .toSorted((one, other) => Number(other.isStandard) - Number(one.isStandard))
    .map(({ name, title, isStandard }) => ({
      ...{ value: name, label: title },
      ...{ group: isStandard ? text.standardGroup : text.customGroup },
      detail: taken.has(name) ? text.fieldTaken : undefined,
    }))
  // It stays there to see, also when the field is gone or cannot hold this any more.
  const isOther = block.field && !options.some(({ value }) => value === block.field)
  const other = isOther && {
    value: block.field!,
    label: chosen ? text.fieldOther(chosen.title) : text.fieldGone(block.field!),
  }
  const isConsent = block.type === 'consent'
  const isMarketing = isConsent && block.marketing
  const choose = (value: string) => {
    const field = value === marketing ? undefined : value || undefined
    if (!isConsent) return tools.change({ ...block, field }, '')
    tools.change({ ...block, field, marketing: value === marketing || undefined }, '')
  }
  return (
    <>
      <ChoiceField
        label={text.field}
        hint={isMarketing ? text.marketingHint : text.fieldHint}
        options={[
          { value: '', label: text.noField },
          ...(isConsent ? [{ value: marketing, label: text.marketing }] : []),
          ...(other ? [other] : []),
          ...options,
        ]}
        value={isMarketing ? marketing : (block.field ?? '')}
        onChange={choose}
      />
      {block.field === 'external_id' && (
        <Notice stacked tone="wait" title={text.externalId}>
          {text.externalIdText}
        </Notice>
      )}
    </>
  )
}

/** Follows the title until someone chooses a name, and is fixed from the first time it is live. */
function Name({ block, tools }: Props) {
  const text = useWords(formWords)
  const [typed, setTyped] = useState<string>()
  const isFixed = tools.published.has(block.id)
  const shown = typed ?? block.name
  const isBad = typed !== undefined && !FieldName.safeParse(typed).success
  return (
    <div onBlur={() => setTyped(undefined)}>
      <Field
        label={text.questionName}
        hint={isFixed ? text.questionNameFixed : text.questionNameHint}
        error={isBad ? text.badName : undefined}
        dir="ltr"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={60}
        readOnly={isFixed}
        value={shown}
        onChange={({ target }) => {
          setTyped(target.value)
          if (FieldName.safeParse(target.value).success) {
            tools.change({ ...block, name: target.value }, `${block.id} name`)
          }
        }}
      />
    </div>
  )
}

/** A number that can be below zero or have a fraction. What someone types only counts when it fits. */
function NumberSetting({
  label,
  unit,
  bad,
  isNeeded,
  fits = () => true,
  value,
  onChange,
}: {
  label: string
  unit?: string
  bad?: string
  /** It cannot be empty. */
  isNeeded?: boolean
  fits?: (value: number) => boolean
  value?: number
  onChange: (value?: number) => void
}) {
  const text = useWords(formWords)
  const [typed, setTyped] = useState<string>()
  const isGood = (typed: string) =>
    typed.trim() ? Number.isFinite(Number(typed)) && fits(Number(typed)) : !isNeeded
  return (
    <div onBlur={() => setTyped(undefined)}>
      <NumberField
        {...{ label, unit }}
        step="any"
        value={typed ?? value ?? ''}
        error={typed !== undefined && !isGood(typed) ? (bad ?? text.badNumber) : undefined}
        onChange={({ target }) => {
          setTyped(target.value)
          if (isGood(target.value)) onChange(target.value.trim() ? Number(target.value) : undefined)
        }}
      />
    </div>
  )
}
