import { CodeIcon, DesktopIcon, DeviceMobileIcon } from '@phosphor-icons/react'
import { api } from '@vocator/plugin-kit/screen'
import { Button, Code, Dialog, Row, Segmented, Stack, toast, useWords } from '@vocator/ui-kit'
import { useState } from 'react'
import { usePhone } from '../use-phone.ts'
import { useQuickTask } from '../use-task.ts'
import { words } from '../words.ts'
import { fillIn, type Content, type Email, type Person } from './draft.ts'
import { emailWords } from './words.ts'

type Width = 'computer' | 'phone'

/**
 * The email in a frame, as the server makes it. It has its own address and headers. Nothing in it
 * can do anything: no scripts, no forms, and no links that open.
 */
function Frame({
  email,
  revision,
  person,
  width,
}: {
  email: Email
  /** The draft that was saved last, so the frame loads again after a change. */
  revision: string
  person: keyof Email['people']
  width: Width
}) {
  const text = useWords(emailWords)
  const address = `/emails/${email.id}/preview?${new URLSearchParams({ person, revision })}`
  return (
    <div className="overflow-x-auto rounded-card bg-surface-strong p-3">
      <iframe
        key={address}
        title={text.previewOf(text.draft)}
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
function Inbox({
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
}: {
  email: Email
  /** The draft as it is now. */
  content: Content
  revision: string
}) {
  const text = useWords(emailWords)
  const phone = usePhone()
  const [width, setWidth] = useState<Width>(phone ? 'phone' : 'computer')
  return (
    <Stack>
      <div className="flex flex-wrap items-end gap-4 *:min-w-0">
        <Segmented
          label={text.width}
          value={width}
          onChange={setWidth}
          options={[
            { value: 'computer', label: text.computer, icon: DesktopIcon },
            { value: 'phone', label: text.phone, icon: DeviceMobileIcon },
          ]}
        />
        <CopyHtml id={email.id} />
      </div>
      <Inbox {...content} person={email.people.sample} />
      <Frame {...{ email, revision, width }} person="sample" />
    </Stack>
  )
}

function CopyHtml({ id }: { id: string }) {
  const text = useWords(emailWords)
  const { done } = useWords(words)
  const quickly = useQuickTask()
  const [shown, setShown] = useState<string>()
  const copy = () =>
    quickly(async () => {
      const { html } = await api<{ html: string }>(`/emails/${id}/html`)
      try {
        await navigator.clipboard.writeText(html)
        toast({ title: text.htmlCopied })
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
        width={720}
        actions={<Button onClick={() => setShown(undefined)}>{done}</Button>}
      >
        <Code>{shown ?? ''}</Code>
      </Dialog>
    </Row>
  )
}
