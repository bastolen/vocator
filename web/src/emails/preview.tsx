import { CodeIcon, DesktopIcon, DeviceMobileIcon } from '@phosphor-icons/react'
import { api } from '@vocator/plugin-kit/screen'
import {
  Button,
  Code,
  Dialog,
  Row,
  Segmented,
  SelectField,
  Stack,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit'
import { useState } from 'react'
import { usePhone } from '../use-phone.ts'
import { useQuickTask } from '../use-task.ts'
import { words } from '../words.ts'
import { fillIn, type Content, type Email, type Person } from './draft.ts'
import { emailWords } from './words.ts'

/** A version by its id, or the draft. */
export const isDraft = (which: string) => which === 'draft'

/** What someone can choose from to look at. */
export function useVersions({ versions }: Email) {
  const text = useWords(emailWords)
  const { number } = useLanguage()
  return [
    { value: 'draft', label: text.draft },
    ...versions.map((version) => ({
      value: version.id,
      label: text.version(number(version.number)),
      detail: version.note || undefined,
    })),
  ]
}

const addressOf = (id: string, page: string, which: string, more: Record<string, string> = {}) =>
  `/emails/${id}/${page}?${new URLSearchParams({ ...(!isDraft(which) && { version: which }), ...more })}`

type Width = 'computer' | 'phone'

/**
 * The email in a frame, as the server makes it. It has its own address and headers. Nothing in it
 * can do anything: no scripts, no forms, and no links that open.
 */
export function Frame({
  email,
  which,
  revision,
  person,
  width,
}: {
  email: Email
  which: string
  /** The draft that was saved last, so the frame loads again after a change. */
  revision: string
  person: keyof Email['people']
  width: Width
}) {
  const text = useWords(emailWords)
  const label = useVersions(email).find(({ value }) => value === which)?.label ?? ''
  const address = addressOf(email.id, 'preview', which, {
    person,
    ...(isDraft(which) && { revision }),
  })
  return (
    <div className="overflow-x-auto rounded-card bg-surface-strong p-3">
      <iframe
        key={address}
        title={text.previewOf(label)}
        src={`/auth/api${address}`}
        sandbox=""
        className="mx-auto block h-[640px] rounded-control bg-white"
        // An email is as wide as a computer from 480 pixels on, so on a phone this scrolls.
        style={
          width === 'phone' ? { width: 375, maxWidth: '100%' } : { width: '100%', minWidth: 660 }
        }
      />
    </div>
  )
}

/** What someone sees before they open the email. */
export function Inbox({
  subject,
  preview,
  person,
}: Pick<Content, 'subject' | 'preview'> & { person: Person }) {
  const text = useWords(emailWords)
  const line = fillIn(preview, person)
  return (
    <div>
      <p>
        <span className="text-text-muted">{text.subject}: </span>
        <b className="font-semibold">
          <bdi>{fillIn(subject, person)}</bdi>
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

export function Preview({
  email,
  content,
  revision,
  which,
  onWhich,
}: {
  email: Email
  /** The draft as it is now. */
  content: Content
  revision: string
  which: string
  onWhich: (which: string) => void
}) {
  const text = useWords(emailWords)
  const phone = usePhone()
  const versions = useVersions(email)
  const [person, setPerson] = useState<'sample' | 'nobody'>('sample')
  const [width, setWidth] = useState<Width>(phone ? 'phone' : 'computer')
  const { sample } = email.people
  const shown = email.versions.find(({ id }) => id === which) ?? content
  return (
    <Stack>
      <div className="flex flex-wrap items-end gap-4 *:min-w-0">
        <div className="w-52 max-sm:w-full">
          <SelectField label={text.shown} options={versions} value={which} onChange={onWhich} />
        </div>
        <div className="w-72 max-sm:w-full">
          <SelectField
            label={text.shownFor}
            value={person}
            onChange={(person) => setPerson(person as 'sample')}
            options={[
              { value: 'sample', label: text.sample(`${sample.firstName} ${sample.lastName}`) },
              { value: 'nobody', label: text.nobody },
            ]}
          />
        </div>
        <Segmented
          label={text.width}
          value={width}
          onChange={setWidth}
          options={[
            { value: 'computer', label: text.computer, icon: DesktopIcon },
            { value: 'phone', label: text.phone, icon: DeviceMobileIcon },
          ]}
        />
        <CopyHtml id={email.id} which={which} />
      </div>
      <Inbox {...shown} person={email.people[person]} />
      <Frame {...{ email, which, revision, person, width }} />
    </Stack>
  )
}

function CopyHtml({ id, which }: { id: string; which: string }) {
  const text = useWords(emailWords)
  const { done } = useWords(words)
  const quickly = useQuickTask()
  const [shown, setShown] = useState<string>()
  const copy = () =>
    quickly(async () => {
      const { html } = await api<{ html: string }>(addressOf(id, 'html', which))
      try {
        await navigator.clipboard.writeText(html)
        toast({ title: text.htmlCopied, detail: text.htmlCopiedText })
      } catch {
        // Not every browser allows it.
        setShown(html)
      }
    })
  return (
    <Row>
      <Button kind="second" icon={CodeIcon} onClick={copy}>
        {text.copyHtml}
      </Button>
      <Dialog
        open={shown !== undefined}
        onClose={() => setShown(undefined)}
        title={text.htmlOf}
        intro={text.htmlCopiedText}
        width={720}
        actions={<Button onClick={() => setShown(undefined)}>{done}</Button>}
      >
        <Code>{shown ?? ''}</Code>
      </Dialog>
    </Row>
  )
}
