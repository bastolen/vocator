import {
  ArrowDownIcon,
  ArrowUpIcon,
  DotsThreeIcon,
  PencilSimpleIcon,
  PlusIcon,
  TextboxIcon,
  TrashIcon,
} from '@phosphor-icons/react'
import { api, useApi, useUser } from '@vocator/plugin-kit/screen'
import {
  Button,
  Content,
  DeleteDialog,
  Dialog,
  Empty,
  IconButton,
  Label,
  List,
  ListItem,
  Menu,
  Page,
  Section,
  Stack,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit'
import { useState } from 'react'
import { FieldForm } from '../fields/field-form.tsx'
import { bySection, useFields, type ContactField, type DeletedField } from '../fields/use-fields.ts'
import { fieldWords } from '../fields/words.ts'
import { useFieldTypes } from '../plugin-parts.tsx'
import { useQuickTask, useTask } from '../use-task.ts'
import { useWhen } from '../when.ts'
import { words } from '../words.ts'

/** Where a field is used. What this person may not see is only in `total`. */
interface Use {
  contacts: number
  emails: { id: string; name: string }[]
  patterns: { id: string; name: string }[]
  segments: { id: string; name: string }[]
  /** How many duplicate rules. */
  rules: number
  total: number
}

/** Isolated, so a title in another direction does not turn the sentence around it. */
const isolate = (title: string) => `\u2068${title}\u2069`

export function FieldsPage() {
  const text = useWords(fieldWords)
  const { may } = useUser()
  const { number } = useLanguage()
  const answer = useFields()
  const [open, setOpen] = useState<{ kind: 'edit' | 'delete' | 'erase'; id: string } | 'new'>()
  const quickly = useQuickTask()
  const close = () => setOpen(undefined)
  const { reload } = answer
  const all = answer.data?.fields ?? []
  const mayEdit = may('fields.edit')

  /** Changes place with the one before or after it under the same heading. */
  const move = (field: ContactField, step: -1 | 1) =>
    quickly(async () => {
      const near = all.filter(({ section }) => section === field.section)
      const other = near[near.indexOf(field) + step]!
      const ids = all.map(({ id }) =>
        id === field.id ? other.id : id === other.id ? field.id : id,
      )
      await api('/contact-fields/order', { method: 'PUT', json: { ids } })
      reload()
      const place = near.indexOf(field) + step + 1
      toast({ title: text.moved(isolate(field.title), number(place)) })
    })

  const chosen = typeof open === 'object' ? open : undefined
  const field = all.find(({ id }) => id === chosen?.id)
  const gone = answer.data?.deleted.find(({ id }) => id === chosen?.id)
  return (
    <Page
      title={text.title}
      intro={text.intro}
      actions={
        mayEdit && (
          <Button icon={PlusIcon} onClick={() => setOpen('new')}>
            {text.newField}
          </Button>
        )
      }
    >
      <Content {...answer}>
        {({ fields, deleted, daysToRestore }) => (
          <Stack gap="large">
            {!fields.length && (
              <Empty icon={TextboxIcon} title={text.none}>
                {text.noneText}
              </Empty>
            )}
            {bySection(fields).map(([section, fields]) => (
              <Section key={section} title={section || text.noSection}>
                <List>
                  {fields.map((field, index) => (
                    <FieldLine
                      key={field.id}
                      field={field}
                      isFirst={!index}
                      isLast={index === fields.length - 1}
                      onMove={(step) => void move(field, step)}
                      onOpen={(kind) => setOpen({ kind, id: field.id })}
                    />
                  ))}
                </List>
              </Section>
            ))}
            {deleted.length > 0 && (
              <Section title={text.deleted}>
                <p className="text-text-muted">{text.deletedIntro(number(daysToRestore))}</p>
                <List>
                  {deleted.map((field) => (
                    <DeletedLine
                      key={field.id}
                      field={field}
                      reload={reload}
                      onErase={() => setOpen({ kind: 'erase', id: field.id })}
                    />
                  ))}
                </List>
              </Section>
            )}
          </Stack>
        )}
      </Content>
      {(open === 'new' || (chosen?.kind === 'edit' && field)) && (
        <FieldForm
          field={field}
          sections={[...new Set(all.map(({ section }) => section).filter(Boolean))]}
          onClose={close}
          onSaved={() => {
            close()
            reload()
          }}
        />
      )}
      {chosen?.kind === 'delete' && field && (
        <DeleteField
          field={field}
          days={answer.data!.daysToRestore}
          onClose={close}
          reload={reload}
        />
      )}
      {chosen?.kind === 'erase' && gone && (
        <EraseField field={gone} onClose={close} reload={reload} />
      )}
    </Page>
  )
}

function FieldLine({
  field,
  isFirst,
  isLast,
  onMove,
  onOpen,
}: {
  field: ContactField
  isFirst: boolean
  isLast: boolean
  onMove: (step: -1 | 1) => void
  onOpen: (kind: 'edit' | 'delete') => void
}) {
  const text = useWords(fieldWords)
  const own = useWords(words)
  const { may } = useUser()
  const ofPlugin = useFieldTypes().find(({ id }) => id === field.pluginType)
  const marks = [
    field.pluginTitle !== null && text.from(field.pluginTitle),
    field.required && text.required,
    field.isUnique && text.unique,
    field.sensitive && text.sensitive,
  ].filter((mark) => typeof mark === 'string')
  const items = [
    ...(may('fields.edit')
      ? [
          { label: text.edit, icon: PencilSimpleIcon, onSelect: () => onOpen('edit') },
          {
            ...{ label: text.moveUp, icon: ArrowUpIcon, disabled: isFirst },
            onSelect: () => onMove(-1),
          },
          {
            ...{ label: text.moveDown, icon: ArrowDownIcon, disabled: isLast },
            onSelect: () => onMove(1),
          },
        ]
      : []),
    ...(may('fields.delete')
      ? [
          {
            ...{ label: text.delete, icon: TrashIcon, danger: true },
            onSelect: () => onOpen('delete'),
          },
        ]
      : []),
  ]
  return (
    <ListItem
      title={field.title}
      detail={
        <>
          {ofPlugin?.title ?? text.types[field.type]} · <span dir="ltr">{field.name}</span>
        </>
      }
      after={
        <span className="flex items-center gap-2">
          <span className="flex flex-wrap justify-end gap-1.5 max-sm:hidden">
            {marks.map((mark) => (
              <Label key={mark}>{mark}</Label>
            ))}
          </span>
          {items.length > 0 && (
            <Menu
              align="end"
              items={items}
              trigger={(open) => (
                <IconButton
                  {...open}
                  icon={DotsThreeIcon}
                  label={own.moreFor(isolate(field.title))}
                />
              )}
            />
          )}
        </span>
      }
    />
  )
}

function DeletedLine({
  field,
  reload,
  onErase,
}: {
  field: DeletedField
  reload: () => void
  onErase: () => void
}) {
  const text = useWords(fieldWords)
  const when = useWhen()
  const quickly = useQuickTask()
  return (
    <ListItem
      title={field.title}
      detail={text.deletedAt(when.moment(field.deletedAt))}
      after={
        <span className="flex gap-2">
          <Button
            kind="second"
            aria-label={`${text.restore}: ${field.title}`}
            onClick={() =>
              quickly(async () => {
                await api(`/contact-fields/${field.id}/restore`, { method: 'POST' })
                reload()
                toast({ title: text.restored(isolate(field.title)) })
              })
            }
          >
            {text.restore}
          </Button>
          <Button kind="second" aria-label={`${text.erase}: ${field.title}`} onClick={onErase}>
            {text.erase}
          </Button>
        </span>
      }
    />
  )
}

function DeleteField({
  field,
  days,
  onClose,
  reload,
}: {
  field: ContactField
  days: number
  onClose: () => void
  reload: () => void
}) {
  const text = useWords(fieldWords)
  const own = useWords(words)
  const { number } = useLanguage()
  const use = useApi<Use>(`/contact-fields/${field.id}/use`)
  const { busy, run, problem } = useTask()
  const title = isolate(field.title)
  if (!use.data) {
    return (
      <Dialog
        open
        onClose={onClose}
        title={own.deleteQuestion(title)}
        actions={<Button onClick={onClose}>{own.cancel}</Button>}
      >
        <Content {...use} kind="form">
          {() => null}
        </Content>
      </Dialog>
    )
  }
  const { contacts, total } = use.data
  if (total) return <InUse title={title} use={use.data} onClose={onClose} />
  return (
    <DeleteDialog
      open
      busy={busy}
      onClose={onClose}
      title={own.deleteQuestion(title)}
      deleteLabel={text.delete}
      keepLabel={own.cancel}
      onDelete={async () => {
        if (!(await run(() => api(`/contact-fields/${field.id}`, { method: 'DELETE' })))) return
        onClose()
        reload()
        toast({ title: own.deleted(title) })
      }}
    >
      {problem ?? (
        <>
          {text.filled(contacts, number(contacts))} {text.deleteText(number(days))}
        </>
      )}
    </DeleteDialog>
  )
}

/** What has a merge tag of the field or compares it, with a link to each. */
function InUse({ title, use, onClose }: { title: string; use: Use; onClose: () => void }) {
  const { may } = useUser()
  const text = useWords(fieldWords)
  const own = useWords(words)
  const { number } = useLanguage()
  const { emails, patterns, segments, rules, total } = use
  const shown = emails.length + patterns.length + segments.length + rules
  const hidden = total - shown
  return (
    <Dialog
      width="medium"
      open
      onClose={onClose}
      title={text.inUseTitle(title)}
      intro={text.inUse}
      actions={<Button onClick={onClose}>{text.close}</Button>}
    >
      <List>
        {emails.map(({ id, name }) => (
          <ListItem key={id} title={name} detail={text.usesEmail} to={`/emails/${id}`} />
        ))}
        {patterns.map(({ id, name }) => (
          <ListItem key={id} title={name} detail={text.usesPattern} to={`/patterns/${id}`} />
        ))}
        {rules > 0 && (
          <ListItem
            title={text.usesRules(rules, number(rules))}
            to={may('duplicates.view') ? '/settings/duplicate-rules' : undefined}
          />
        )}
        {segments.map(({ id, name }) => (
          <ListItem key={id} title={name} detail={text.usesSegment} to={`/segments/${id}`} />
        ))}
        {hidden > 0 && <ListItem title={text.inUseHidden(hidden, number(hidden))} />}
      </List>
    </Dialog>
  )
}

function EraseField({
  field,
  onClose,
  reload,
}: {
  field: DeletedField
  onClose: () => void
  reload: () => void
}) {
  const text = useWords(fieldWords)
  const own = useWords(words)
  const { busy, run, problem } = useTask()
  const title = isolate(field.title)
  return (
    <DeleteDialog
      open
      busy={busy}
      onClose={onClose}
      title={text.eraseQuestion(title)}
      deleteLabel={text.erase}
      keepLabel={own.cancel}
      onDelete={async () => {
        const work = () => api(`/contact-fields/${field.id}/values`, { method: 'DELETE' })
        if (!(await run(work))) return
        onClose()
        reload()
        toast({ title: text.erased(title) })
      }}
    >
      {problem ?? text.eraseText}
    </DeleteDialog>
  )
}
