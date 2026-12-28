import { Field, SelectField, Stack, TextArea, useWords } from '@vocator/ui-kit'
import {
  formTextKeys,
  type FormAfter,
  type FormTexts,
} from '../../../server/src/form-content.ts'
import type { FormProblem } from '../../../server/src/form-problems.ts'
import { formWords } from './words.ts'

/** The text of the button, what happens after sending, and what visitors read in between. */
export function FormSettings({
  texts,
  after,
  problems,
  say,
  onChange,
  onAfter,
}: {
  texts: FormTexts
  after: FormAfter
  problems: FormProblem[]
  say: (problem: FormProblem) => string
  onChange: (change: Partial<FormTexts>) => void
  onAfter: (change: Partial<FormAfter>) => void
}) {
  const text = useWords(formWords)
  const [submit, ...messages] = formTextKeys
  const errorAt = (place: string) => {
    const problem = problems.find(({ at }) => at === place)
    return problem && say(problem)
  }
  const fieldOf = (key: (typeof formTextKeys)[number]) => {
    const [place] = texts[key].match(/\{(least|most)\}/) ?? []
    return {
      name: `texts-${key}`,
      label: text.texts[key],
      hint: place && text.placeOfNumber(place),
      error: errorAt(`texts-${key}`),
      maxLength: 500,
      value: texts[key],
      onChange: ({ target }: { target: { value: string } }) => onChange({ [key]: target.value }),
    }
  }
  return (
    <Stack>
      <Field autoComplete="off" {...fieldOf(submit)} />
      <SelectField
        label={text.after}
        options={(['message', 'page'] as const).map((value) => ({
          value,
          label: text.afterKinds[value],
        }))}
        value={after.type}
        onChange={(type) => onAfter({ type: type as FormAfter['type'] })}
      />
      {after.type === 'message' ? (
        <TextArea
          rows={3}
          name="after-text"
          label={text.afterText}
          error={errorAt('after-text')}
          maxLength={2000}
          value={after.text}
          onChange={({ target }) => onAfter({ text: target.value })}
        />
      ) : (
        <Field
          name="after-link"
          type="url"
          dir="ltr"
          autoComplete="off"
          placeholder="https://"
          label={text.afterLink}
          hint={text.afterLinkHint}
          error={errorAt('after-link')}
          maxLength={2000}
          value={after.link}
          onChange={({ target }) => onAfter({ link: target.value })}
        />
      )}
      <h3 className="mt-2 font-semibold">{text.messages}</h3>
      <p className="-mt-2 text-small text-text-muted">{text.messagesHint}</p>
      {messages.map((key) => (
        <TextArea key={key} rows={2} {...fieldOf(key)} />
      ))}
    </Stack>
  )
}
