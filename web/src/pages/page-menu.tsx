import {
  CopyIcon,
  DotsThreeIcon,
  EyeSlashIcon,
  LinkIcon,
  PencilSimpleIcon,
  TrashIcon,
} from '@phosphor-icons/react'
import { api, useUser } from '@vocator/plugin-kit/screen'
import {
  Button,
  DeleteDialog,
  Dialog,
  IconButton,
  Menu,
  toast,
  useWords,
  type MenuItem,
} from '@vocator/ui-kit'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { isolate, Named } from '../forms/form-menu.tsx'
import { useTask } from '../use-task.ts'
import { words } from '../words.ts'
import { AddressDialog } from './address.tsx'
import { pageWords } from './words.ts'

type Asked = 'rename' | 'address' | 'copy' | 'unpublish' | 'delete'

interface Props {
  page: { id: string; name: string; address: string; published: boolean }
  /** For a page that is open: saves what is still on its way, and says whether that worked. */
  beforeCopy?: () => Promise<boolean>
  /** After another name or address, or when it is offline. */
  onChanged: () => void
  onDeleted: () => void
}

/** The name, a copy and deleting, for whoever may do that. */
export function PageMenu({ page, beforeCopy, onChanged, onDeleted }: Props) {
  const text = useWords(pageWords)
  const own = useWords(words)
  const { may } = useUser()
  const navigate = useNavigate()
  const { busy, run, problem, clear } = useTask()
  const [open, setOpen] = useState<Asked>()
  const { id, name, address, published } = page
  const items: MenuItem[] = []
  const start = (what: Asked) => () => {
    clear()
    setOpen(what)
  }
  if (may('pages.edit')) {
    items.push({ label: text.rename, icon: PencilSimpleIcon, onSelect: start('rename') })
    items.push({ label: text.changeAddress, icon: LinkIcon, onSelect: start('address') })
    items.push({ label: text.copy, icon: CopyIcon, onSelect: start('copy') })
    if (published) {
      items.push({ label: text.unpublish, icon: EyeSlashIcon, onSelect: start('unpublish') })
    }
  }
  if (may('pages.delete')) {
    if (items.length) items.push('divider')
    items.push({ label: own.delete, icon: TrashIcon, danger: true, onSelect: start('delete') })
  }
  if (!items.length) return null
  const onClose = () => setOpen(undefined)
  const rename = (name: string) =>
    run(async () => {
      await api(`/pages/${id}/name`, { method: 'PUT', json: { name } })
      toast({ title: text.renamed(isolate(name.trim())) })
      onClose()
      onChanged()
    })
  const copy = (name: string) =>
    run(async () => {
      if (beforeCopy && !(await beforeCopy())) return onClose()
      const copy = await api<{ id: string }>(`/pages/${id}/copy`, { json: { name } })
      toast({ title: text.copied(isolate(name.trim())) })
      onClose()
      navigate(`/pages/${copy.id}`)
    })
  const unpublish = () =>
    run(async () => {
      await api(`/pages/${id}/unpublish`, { json: {} })
      toast({ title: text.unpublished })
      onClose()
      onChanged()
    })
  async function remove() {
    if (!(await run(() => api(`/pages/${id}`, { method: 'DELETE' })))) return
    toast({ title: own.deleted(name) })
    onDeleted()
  }
  return (
    <>
      <Menu
        align="end"
        items={items}
        trigger={(open) => <IconButton {...open} icon={DotsThreeIcon} label={own.moreFor(name)} />}
      />
      {open === 'rename' && (
        <Named {...{ busy, problem, onClose }} title={text.rename} name={name} onSave={rename} />
      )}
      {open === 'address' && (
        <AddressDialog
          {...{ id, address, published, onClose }}
          onDone={() => {
            onClose()
            onChanged()
          }}
        />
      )}
      {open === 'unpublish' && (
        <Dialog
          open
          onClose={onClose}
          onSubmit={unpublish}
          title={text.unpublishTitle(isolate(name))}
          actions={
            <>
              <Button type="button" kind="second" onClick={onClose}>
                {own.cancel}
              </Button>
              <Button kind="danger" busy={busy}>
                {text.unpublish}
              </Button>
            </>
          }
        >
          <p>{text.unpublishText}</p>
          {problem && <p className="text-danger">{problem}</p>}
        </Dialog>
      )}
      {open === 'copy' && (
        <Named
          {...{ busy, problem, onClose }}
          title={text.copy}
          name={text.copyOf(name).slice(0, 200)}
          onSave={copy}
        />
      )}
      {open === 'delete' && (
        <DeleteDialog
          open
          busy={busy}
          onClose={onClose}
          onDelete={remove}
          title={own.deleteQuestion(name)}
          deleteLabel={text.deletePage}
        >
          {problem ? <span className="text-danger">{problem}</span> : [text.deleteText, published && text.deleteLive].filter(Boolean).join(' ')}
        </DeleteDialog>
      )}
    </>
  )
}
