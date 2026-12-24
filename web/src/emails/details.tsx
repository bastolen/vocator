import { Field, MergeTextField, Section, Stack, useWords, type TextPart } from '@vocator/ui-kit'
import { utmTags } from '../../../server/src/email-content.ts'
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
  const { subject, preview, replyTo = '', utm = {} } = content
  return (
    <Stack gap="large" className="max-w-2xl">
      <Stack className="gap-5!">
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
          name="preview"
          label={text.previewLine}
          error={errorOf('preview')}
          hint={text.previewLineHint}
          fields={fields}
          value={preview}
          onChange={(preview) => set({ preview: known(preview) })}
        />
        <Field
          name="replyTo"
          type="email"
          label={text.replyTo}
          hint={text.replyToHint}
          error={errorOf('replyTo')}
          autoComplete="off"
          maxLength={254}
          value={replyTo}
          onChange={({ target }) => set({ replyTo: target.value || undefined })}
        />
      </Stack>
      <Section title={text.utm} intro={text.utmIntro}>
        <div className="grid gap-5 sm:grid-cols-2">
          {utmTags.map((tag) => {
            const [label, hint] = text.utmTags[tag]
            return (
              <Field
                key={tag}
                label={label}
                hint={hint}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={200}
                value={utm[tag] ?? ''}
                onChange={({ target }) => {
                  const { [tag]: _, ...others } = draft.get().content.utm ?? {}
                  const next = target.value ? { ...others, [tag]: target.value } : others
                  set({ utm: Object.keys(next).length ? next : undefined })
                }}
              />
            )
          })}
        </div>
      </Section>
    </Stack>
  )
}

/** The field only offers the ones that an email knows. */
const known = (parts: TextPart[]) => parts as Content['subject']
