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
      {hasOptions(block) && <Options block={block} tools={tools} />}
      <Kind block={block} tools={tools} />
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
      {!isHidden && (
        <TextArea
          label={text.error}
          hint={text.errorHint}
          rows={2}
          maxLength={500}
          value={block.error ?? ''}
          onChange={({ target }) => change({ error: target.value || undefined })}
        />
      )}
      <Name block={block} tools={tools} />
    </Stack>
  )
}

const hasPlaceholder = ({ type }: Question) =>
  ['text', 'long-text', 'email', 'phone', 'number', 'url', 'dropdown'].includes(type)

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
            <Notice tone="wait">{text.consentChecked}</Notice>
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
  return (
    <>
      <ChoiceField
        label={text.field}
        hint={text.fieldHint}
        options={[{ value: '', label: text.noField }, ...(other ? [other] : []), ...options]}
        value={block.field ?? ''}
        onChange={(field) => tools.change({ ...block, field: field || undefined }, '')}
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

/** The answers to choose from, and whether the contact field knows each of them. */
function Options({ block, tools }: Props<WithOptions>) {
  const text = useWords(formWords)
  const { number } = useLanguage()
  const { fields } = useFormFields()
  const { options } = block
  const field = fields.find(({ name }) => name === block.field)
  const limited: ShownField | undefined =
    field && (field.type === 'choice' || field.type === 'choices') ? field : undefined
  const unknown = new Set(limited ? unknownOptions(block, limited) : [])
  const before = tools.published.get(block.id)
  const live = before && hasOptions(before) ? before.options : []
  /** Someone else already uses these, so another label does not change them. */
  const isKept = (value: string) =>
    [...live, ...(limited?.options ?? [])].some((option) => option.value === value)
  const nameOf = (index: number, part: string) => `${block.id}-${part}-${index}`
  // The field is only there after the next draw.
  const focus = (index: number) =>
    requestAnimationFrame(() =>
      [...document.getElementsByName(nameOf(index, 'label'))]
        .find((element) => element.checkVisibility())
        ?.focus(),
    )
  function move(index: number, to: number) {
    const next = options.toSpliced(index, 1).toSpliced(to, 0, options[index]!)
    tools.change({ ...block, options: next }, '')
    focus(to)
  }
  return (
    <div role="group" aria-label={text.options} className="flex flex-col gap-2">
      <span aria-hidden className="text-[13.5px] leading-[18px] font-semibold">
        {text.options}
      </span>
      <p className="text-small text-text-muted">{text.optionsHint}</p>
      <ul
        className={cx(
          'flex flex-col gap-3',
          options.length > 8 && 'max-h-96 overflow-y-auto rounded-control border border-line p-2',
        )}
      >
        {options.map((option, index) => {
          const place = number(index + 1)
          return (
            <li key={index} className="flex items-start gap-1">
              <div className="flex min-w-0 grow flex-col gap-1">
                <Field
                  hideLabel
                  label={text.labelOf(place)}
                  placeholder={text.label}
                  name={nameOf(index, 'label')}
                  autoComplete="off"
                  maxLength={200}
                  value={option.label}
                  onChange={({ target }) =>
                    tools.change(
                      changeOption(block, index, { label: target.value }, isKept),
                      nameOf(index, 'label'),
                    )
                  }
                />
                <Field
                  hideLabel
                  label={text.valueOf(place)}
                  placeholder={text.value}
                  name={nameOf(index, 'value')}
                  autoComplete="off"
                  maxLength={200}
                  value={option.value}
                  className="text-text-muted"
                  onChange={({ target }) =>
                    tools.change(
                      changeOption(block, index, { value: target.value }, isKept),
                      nameOf(index, 'value'),
                    )
                  }
                />
                {limited && option.value && (
                  <span
                    className={cx(
                      'flex items-center gap-1.5 text-small',
                      unknown.has(option) ? 'text-text' : 'text-text-muted',
                    )}
                  >
                    <Glyph icon={unknown.has(option) ? WarningIcon : CheckIcon} size={14} />
                    {unknown.has(option) ? text.noSuchOption : text.hasOption}
                  </span>
                )}
              </div>
              <Menu
                align="end"
                items={[
                  {
                    ...{ label: text.moveUp, icon: ArrowUpIcon, disabled: !index },
                    onSelect: () => move(index, index - 1),
                  },
                  {
                    ...{ label: text.moveDown, icon: ArrowDownIcon },
                    disabled: index === options.length - 1,
                    onSelect: () => move(index, index + 1),
                  },
                  'divider',
                  {
                    ...{ label: text.removeOption, icon: TrashIcon, danger: true },
                    onSelect: () => {
                      tools.change(removeOption(block, index), '')
                      if (options.length > 1) focus(Math.min(index, options.length - 2))
                    },
                  },
                ]}
                trigger={(open) => (
                  <IconButton {...open} icon={DotsThreeIcon} label={text.moreForOption(place)} />
                )}
              />
            </li>
          )
        })}
      </ul>
      {options.length < formLimits.options && (
        <Button
          type="button"
          kind="second"
          size="small"
          icon={PlusIcon}
          className="self-start max-sm:h-11"
          onClick={() => {
            tools.change({ ...block, options: [...options, { label: '', value: '' }] }, '')
            focus(options.length)
          }}
        >
          {text.addOption}
        </Button>
      )}
      {limited && unknown.size > 0 && (
        <Notice tone="info">{text.onlyInEntry(`\u2068${limited.title}\u2069`)}</Notice>
      )}
      {limited && limited.options.length > 0 && unknown.size > 0 && (
        <Button
          type="button"
          kind="quiet"
          size="small"
          className="self-start text-start max-sm:min-h-11"
          onClick={() => tools.change(setOptions(block, structuredClone(limited.options)), '')}
        >
          {text.takeOptions}
        </Button>
      )}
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
