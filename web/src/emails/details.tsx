import { Field, MergeTextField, Stack, useWords, type TextPart } from '@vocator/ui-kit'
import type { Content, Draft } from './draft.ts'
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
  const fields = Object.entries(text.fields).map(([id, label]) => ({ id, label }))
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
      <MergeTextField
        name="subject"
        label={text.subject}
        error={errorOf('subject')}
        fields={fields}
        value={subject}
        onChange={(subject) => set({ subject: known(subject) })}
      />
      <MergeTextField
        label={text.previewLine}
        hint={text.previewLineHint}
        fields={fields}
        value={preview}
        onChange={(preview) => set({ preview: known(preview) })}
      />
    </Stack>
  )
}

/** The field only offers the ones that an email knows. */
const known = (parts: TextPart[]) => parts as Content['subject']
