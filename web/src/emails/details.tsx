import { Field, Stack, useWords } from '@vocator/ui-kit'
import type { Content, Draft, Part } from './draft.ts'
import { emailWords } from './words.ts'

/** Everything about the email that is not in the email itself. */
export function Details({
  draft,
  name,
  content,
  errorOf,
}: {
  draft: Draft
  name: string
  content: Content
  errorOf: (at: string) => string | undefined
}) {
  const text = useWords(emailWords)
  // Two fields can change before the page is drawn again, so this starts from the newest.
  const set = (change: Partial<Content>) =>
    draft.change({ content: { ...draft.get().content, ...change } })
  const { subject, preview } = content
  return (
    <Stack className="max-w-2xl gap-5!">
      <Field
        name="name"
        label={text.name}
        hint={text.nameHint}
        error={name.trim() ? undefined : text.nameEmpty}
        autoComplete="off"
        maxLength={200}
        value={name}
        onChange={({ target }) => draft.change({ name: target.value })}
      />
      <Field
        name="subject"
        label={text.subject}
        error={errorOf('subject')}
        autoComplete="off"
        maxLength={1000}
        value={textOf(subject)}
        onChange={({ target }) => set({ subject: partsOf(target.value) })}
      />
      <Field
        label={text.previewLine}
        hint={text.previewLineHint}
        autoComplete="off"
        maxLength={1000}
        value={textOf(preview)}
        onChange={({ target }) => set({ preview: partsOf(target.value) })}
      />
    </Stack>
  )
}

const textOf = (parts: Part[]) =>
  parts.map((part) => (part.type === 'text' ? part.text : '')).join('')
const partsOf = (text: string): Content['subject'] => (text ? [{ type: 'text', text }] : [])
