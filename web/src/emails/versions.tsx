import { EnvelopeSimpleIcon } from '@phosphor-icons/react'
import { useUser } from '@vocator/plugin-kit/screen'
import { Button, Empty, List, ListItem, useLanguage, useWords } from '@vocator/ui-kit'
import { useWhen } from '../when.ts'
import type { Email } from './draft.ts'
import { emailWords } from './words.ts'

/** Everything that was published, the newest first. */
export function Versions({ email, onOpen }: { email: Email; onOpen: (version: string) => void }) {
  const text = useWords(emailWords)
  const when = useWhen()
  const { number } = useLanguage()
  const me = useUser()
  const { versions } = email

  if (!versions.length) {
    return (
      <Empty icon={EnvelopeSimpleIcon} title={text.noVersions}>
        {me.may('emails.edit') && text.noVersionsText}
      </Empty>
    )
  }

  return (
    <div className="max-w-3xl">
      <List>
        {versions.map((version) => {
          const title = text.version(number(version.number))
          return (
            <ListItem
              key={version.id}
              title={title}
              detail={
                <>
                  {version.note && (
                    <span className="block text-body text-text">
                      <bdi>{version.note}</bdi>
                    </span>
                  )}
                  {text.by(when.moment(version.createdAt), `\u2068${version.maker}\u2069`)}
                </>
              }
              after={
                <Button
                  kind="second"
                  size="small"
                  aria-label={`${text.open}: ${title}`}
                  onClick={() => onOpen(version.id)}
                >
                  {text.open}
                </Button>
              }
            />
          )
        })}
      </List>
    </div>
  )
}
