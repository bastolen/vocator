import { useWords } from '@vocator/ui-kit'
import { fillIn, type Content } from './draft.ts'
import { emailWords } from './words.ts'

/** What someone sees before they open the email. */
export function Inbox({ subject, preview }: Pick<Content, 'subject' | 'preview'>) {
  const text = useWords(emailWords)
  const line = fillIn(preview)
  return (
    <div>
      <p>
        <span className="text-text-muted">{text.subject}: </span>
        <b className="font-semibold">
          <bdi>{fillIn(subject)}</bdi>
        </b>
      </p>
      {line && (
        <p>
          <span className="text-text-muted">{text.previewLine}: </span>
          <bdi>{line}</bdi>
        </p>
      )}
    </div>
  )
}
