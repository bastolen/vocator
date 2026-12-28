import { CodeIcon, TrayIcon } from '@phosphor-icons/react'
import { useUser } from '@vocator/plugin-kit/screen'
import { Button, Code, Dialog, IconButton, Loading, useWords } from '@vocator/ui-kit'
import { useState } from 'react'
import { headingOf, type FormContent } from '../../../server/src/form-content.ts'
import { usePhone } from '../use-phone.ts'
import { entryWords } from './entry-words.ts'
import { formWords } from './words.ts'

/** To what people sent, for who may see that. */
export function EntriesLink({ id }: { id: string }) {
  const { entries } = useWords(entryWords)
  const phone = usePhone()
  if (!useUser().may('entries.view')) return null
  const link = { icon: TrayIcon, to: `/forms/${id}/entries` }
  if (phone) return <IconButton {...link} label={entries} />
  return (
    <Button kind="second" {...link}>
      {entries}
    </Button>
  )
}

interface Props {
  form: { published: FormContent | null; address: string }
}

/** Gives the code for a website. */
export function PlaceButton({ form: { published, address } }: Props) {
  const text = useWords(formWords)
  const [open, setOpen] = useState(false)
  const [height, setHeight] = useState<number>()
  const close = () => setOpen(false)
  const phone = usePhone()
  const button = { icon: CodeIcon, onClick: () => setOpen(true) }
  return (
    <>
      {phone ? (
        <IconButton {...button} label={text.place} />
      ) : (
        <Button kind="second" {...button}>
          {text.place}
        </Button>
      )}
      {open && (
        <Dialog
          large
          open
          onClose={close}
          title={text.place}
          intro={published ? text.placeText : text.placeFirst}
          actions={
            <Button type="button" kind="second" onClick={close}>
              {text.placeDone}
            </Button>
          }
        >
          {published && (
            <>
              {height ? (
                <Code label={text.placeCode}>{codeFor(published, address, height)}</Code>
              ) : (
                <Loading />
              )}
              <p className="text-small text-text-muted">{text.placeHeight}</p>
              {/* The real form, out of sight, to see how high it is. */}
              <iframe
                aria-hidden
                tabIndex={-1}
                title={text.form}
                src={new URL(address).pathname}
                className="pointer-events-none invisible fixed top-0 h-px w-[640px]"
                style={{ insetInlineStart: -9999 }}
                onLoad={({ currentTarget }) => setHeight(heightOf(currentTarget))}
              />
            </>
          )}
        </Dialog>
      )}
    </>
  )
}

/**
 * With some room for messages. When the browser does not tell, most forms fit in this. A form with
 * steps is as high as its highest step, with every question that has a condition.
 */
function heightOf({ contentDocument }: HTMLIFrameElement) {
  const main = contentDocument?.querySelector('main')
  if (!main) return 600
  for (const part of main.querySelectorAll<HTMLElement>('fieldset[hidden]')) part.hidden = false
  const steps = [...main.querySelectorAll<HTMLElement>('.step')].map((step) => step.offsetHeight)
  const all = steps.reduce((sum, height) => sum + height, 0)
  const height = main.scrollHeight - all + Math.max(0, ...steps)
  return Math.ceil(height / 10) * 10 + 40
}

const safe = (text: string) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;')

/**
 * The name of the form is only for colleagues, so visitors get its heading. The `referrerpolicy` lets
 * Vocator know which page the form is on, also when the website tells that to nobody else.
 */
const codeFor = (content: FormContent, address: string, height: number) =>
  `<iframe src="${safe(address)}" title="${safe(headingOf(content))}" width="100%" height="${height}" style="border: 0" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe>`
