import { Field, Stack, TextArea, useWords } from '@vocator/ui-kit'
import { formTextKeys, type FormTexts } from '../../../server/src/form-content.ts'
import type { FormProblem } from '../../../server/src/form-problems.ts'
import { formWords } from './words.ts'

/** The text of the button, and what visitors read when an answer is not right. */
export function FormSettings({
  texts,
  problems,
  say,
  onChange,
}: {
  texts: FormTexts
  problems: FormProblem[]
  say: (problem: FormProblem) => string
  onChange: (change: Partial<FormTexts>) => void
}) {
  const text = useWords(formWords)
  const [submit, ...messages] = formTextKeys
  const fieldOf = (key: (typeof formTextKeys)[number]) => {
    const problem = problems.find(({ at }) => at === `texts-${key}`)
    const [place] = texts[key].match(/\{(least|most)\}/) ?? []
    return {
      name: `texts-${key}`,
      label: text.texts[key],
      hint: place && text.place(place),
      error: problem && say(problem),
      maxLength: 500,
      value: texts[key],
      onChange: ({ target }: { target: { value: string } }) => onChange({ [key]: target.value }),
    }
  }
  return (
    <Stack>
      <Field autoComplete="off" {...fieldOf(submit)} />
      <h3 className="mt-2 font-semibold">{text.messages}</h3>
      <p className="-mt-2 text-small text-text-muted">{text.messagesHint}</p>
      {messages.map((key) => (
        <TextArea key={key} rows={2} {...fieldOf(key)} />
      ))}
    </Stack>
  )
}
