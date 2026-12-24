import { api } from '@vocator/plugin-kit/screen'
import { DeleteDialog, toast, useWords } from '@vocator/ui-kit'
import { themeWords } from '../settings/theme-words.ts'
import { useTask } from '../use-task.ts'
import { words } from '../words.ts'

/** A template that someone saved from an email. */
export interface Saved {
  id: string
  name: string
  theme: string | null
  maker: string | null
  mayDelete: boolean
}

/** The theme of a template and who saved it. The names stay in one piece, also from right to left. */
export const savedDetail = (text: typeof themeWords.en, { theme, maker }: Saved) =>
  text.savedDetail(`\u2068${theme ?? 'Vocator'}\u2069`, maker ? `\u2068${maker}\u2069` : undefined)

export function DeleteTemplate({
  template: { id, name },
  onClose,
  onDone,
}: {
  template: Saved
  onClose: () => void
  onDone: () => void
}) {
  const text = useWords(themeWords)
  const own = useWords(words)
  const { busy, run, problem } = useTask()
  const remove = async () => {
    if (!(await run(() => api(`/templates/${id}`, { method: 'DELETE' })))) return
    toast({ title: own.deleted(name) })
    onDone()
  }
  return (
    <DeleteDialog
      open
      busy={busy}
      onClose={onClose}
      onDelete={remove}
      title={own.deleteQuestion(name)}
      deleteLabel={text.deleteTemplate}
    >
      {problem ?? text.deleteTemplateText}
    </DeleteDialog>
  )
}
