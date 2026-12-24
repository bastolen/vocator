import { FileIcon, TrashIcon } from '@phosphor-icons/react'
import { api, useApi, type ApiError } from '@vocator/plugin-kit/screen'
import {
  Button,
  Dialog,
  Field,
  Glyph,
  IconButton,
  Notice,
  PreviewCards,
  useLanguage,
  useWords,
  type PreviewCard,
} from '@vocator/ui-kit'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import type { Theme } from '../../../server/src/email-style.ts'
import { themeWords } from '../settings/theme-words.ts'
import { useTask } from '../use-task.ts'
import { words } from '../words.ts'
import { DeleteTemplate, savedDetail, type Saved } from './templates.tsx'
import { emailWords } from './words.ts'

interface Templates {
  themes: { theme: Theme; templates: { id: string; name: string }[] }[]
  saved: Saved[]
}

const empty = 'empty'

/** Asks for a name, and what to start with when there are templates. */
export function NewEmail({ onClose }: { onClose: () => void }) {
  const text = useWords(emailWords)
  const themeText = useWords(themeWords)
  const own = useWords(words)
  const { language } = useLanguage()
  const navigate = useNavigate()
  const found = useApi<Templates>('/themes')
  const [name, setName] = useState('')
  const [start, setStart] = useState(empty)
  const [deleting, setDeleting] = useState<Saved>()
  const choices = useRef<HTMLDivElement>(null)
  const { busy, run, problem, error, clear } = useTask()
  const isGone = error?.code === 'no-template'

  const card = ({ id, name }: { id: string; name: string }) => ({
    ...{ value: id, title: name },
    preview: <TemplatePreview id={id} name={name} />,
  })
  const groups: { title: string; options: PreviewCard<string>[] }[] = [
    {
      title: themeText.saved,
      options: (found.data?.saved ?? []).map((template) => ({
        ...card(template),
        detail: savedDetail(themeText, template),
        action: template.mayDelete && (
          <IconButton
            icon={TrashIcon}
            label={themeText.deleteThis(template.name)}
            onClick={() => setDeleting(template)}
          />
        ),
      })),
    },
    ...(found.data?.themes ?? []).map(({ theme, templates }) => ({
      title: theme.names?.[language] ?? theme.name,
      options: templates.map(card),
    })),
  ].filter(({ options }) => options.length)

  // What someone chose can be deleted in the meantime.
  const isThere = groups.some(({ options }) => options.some(({ value }) => value === start))
  const chosen = isThere ? start : empty

  const make = () =>
    run(async () => {
      const json = { name, ...(chosen !== empty && { template: chosen }) }
      try {
        const { id } = await api<{ id: string }>('/emails', { json })
        navigate(`/emails/${id}`)
      } catch (error) {
        // Someone deleted it while this was open.
        if ((error as ApiError).code === 'no-template') found.reload()
        throw error
      }
    })

  function deleted() {
    setDeleting(undefined)
    found.reload()
    // The button that had the focus goes away.
    requestAnimationFrame(() =>
      choices.current?.querySelector<HTMLElement>('input:checked')?.focus(),
    )
  }

  return (
    <>
      <Dialog
        large
        open
        width={groups.length ? 760 : undefined}
        onClose={onClose}
        onSubmit={make}
        title={text.newEmail}
        actions={
          <>
            <Button type="button" kind="second" onClick={onClose}>
              {own.cancel}
            </Button>
            <Button busy={busy}>{text.makeEmail}</Button>
          </>
        }
      >
        <Field
          label={text.name}
          hint={text.nameHint}
          error={isGone ? undefined : problem}
          autoComplete="off"
          height={44}
          maxLength={200}
          autoFocus
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        {isGone && <Notice tone="bad">{problem}</Notice>}
        {found.state === 'failed' && (
          <Notice
            tone="wait"
            action={
              <Button type="button" kind="second" size="small" onClick={found.onRetry}>
                {text.loadAgain}
              </Button>
            }
          >
            {text.templatesFailed}
          </Notice>
        )}
        {groups.length > 0 && (
          // The buttons stay in view with many templates. The space is for the lines around a card.
          <div
            ref={choices}
            className="-m-1.5 max-h-[max(240px,100dvh-380px)] overflow-y-auto p-1.5 max-sm:max-h-[48dvh]"
          >
            <PreviewCards
              label={text.startWith}
              value={chosen}
              onChange={(start) => {
                setStart(start)
                clear()
              }}
              groups={[
                {
                  options: [
                    {
                      value: empty,
                      title: text.emptyEmail,
                      preview: <Glyph icon={FileIcon} size={32} className="text-text-muted" />,
                    },
                  ],
                },
                ...groups,
              ]}
            />
          </div>
        )}
      </Dialog>
      {/* Not in the dialog, because that is a form already. */}
      {deleting && (
        <DeleteTemplate
          template={deleting}
          onClose={() => setDeleting(undefined)}
          onDone={deleted}
        />
      )}
    </>
  )
}

/**
 * The template as the server makes it, but small. Like the preview of an email, nothing in it can do
 * anything. It loads when it comes into view. The browser can wait for that too, but it already
 * starts far away, so with 30 templates it would load all of them.
 */
function TemplatePreview({ id, name }: { id: string; name: string }) {
  const place = useRef<HTMLSpanElement>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some(({ isIntersecting }) => isIntersecting)) return
      setSeen(true)
      observer.disconnect()
    })
    observer.observe(place.current!)
    return () => observer.disconnect()
  }, [])
  return (
    <span ref={place} className="absolute inset-0">
      {seen && (
        <iframe
          title={name}
          src={`/auth/api/templates/${id}/preview`}
          sandbox=""
          tabIndex={-1}
          // Wide enough for the layout of a computer, also on a phone.
          className="absolute start-0 top-0 size-[400%] origin-top-left scale-25 bg-white rtl:origin-top-right"
        />
      )}
    </span>
  )
}
