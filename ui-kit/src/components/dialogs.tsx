import { TrashIcon, XIcon } from '@phosphor-icons/react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Button, IconButton } from './actions.tsx'
import { cx, IconTile, type Icon, type Tone } from './base.tsx'
import { Field } from './fields.tsx'
import { floating } from './menus.tsx'
import { useText } from './language.tsx'

export interface DialogProps {
  open: boolean
  /** Called on Escape, on a click outside and on the close button. */
  onClose: () => void
  /** Asks the question or names the task. */
  title: string
  /** One or two sentences under the title. */
  intro?: ReactNode
  icon?: Icon
  tone?: Tone | 'wine'
  /** Fills the top on wine, for example with a `Flow`. Only for going live. */
  top?: ReactNode
  /** Buttons, with the main one last. */
  actions?: ReactNode
  /** Makes the dialog a form, so Enter works too. */
  onSubmit?: () => void
  children?: ReactNode
}

/** For a decision that cannot wait, or up to three fields. On a phone it comes up from the bottom. */
export function Dialog({
  open,
  onClose,
  title,
  intro,
  icon,
  tone,
  top,
  actions,
  onSubmit,
  children,
}: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  const text = useText()

  useEffect(() => {
    if (open) dialog.current?.showModal()
    else dialog.current?.close()
  }, [open])

  const inside = (
    <>
      {children && <div className="mt-[18px] flex flex-col gap-4">{children}</div>}
      {actions && (
        <div className="mt-6 flex flex-wrap items-center justify-end gap-2 max-sm:flex-col-reverse max-sm:items-stretch">
          {actions}
        </div>
      )}
    </>
  )

  return (
    <dialog
      ref={dialog}
      data-surface="white"
      aria-labelledby={id}
      aria-describedby={intro ? `${id}-intro` : undefined}
      // This comes a moment late, when it may already be open again.
      onClose={(event) => !event.currentTarget.open && onClose()}
      onClick={(event) => event.target === event.currentTarget && onClose()}
      className={cx(
        floating,
        'm-auto w-[460px] max-w-[calc(100vw-32px)] overflow-y-auto p-0',
        'max-sm:mt-auto max-sm:mb-0 max-sm:w-full max-sm:max-w-full max-sm:rounded-t-[18px] max-sm:rounded-b-none',
      )}
    >
      {top && (
        <div data-surface="wine" className="grid place-items-center px-[30px] py-6">
          {top}
        </div>
      )}
      <div className="relative px-[30px] pt-7 pb-[26px] max-sm:px-5">
        {icon && (
          <div className="mb-[18px]">
            <IconTile icon={icon} tone={tone} size={46} />
          </div>
        )}
        <h2
          id={id}
          className="pe-8 font-display text-heading font-bold tracking-[-0.012em] rtl:tracking-normal"
        >
          {title}
        </h2>
        {intro && (
          <p id={`${id}-intro`} className="mt-2 text-[15.5px] leading-[23px] text-text-muted">
            {intro}
          </p>
        )}
        {onSubmit ? (
          <form
            onSubmit={(event) => {
              event.preventDefault()
              onSubmit()
            }}
          >
            {inside}
          </form>
        ) : (
          inside
        )}
        <IconButton
          icon={XIcon}
          label={text.close}
          onClick={onClose}
          className="absolute! top-4 end-4"
        />
      </div>
    </dialog>
  )
}

export interface DeleteDialogProps {
  open: boolean
  onClose: () => void
  onDelete: () => void
  /** Such as “Delete “Test list 2”?” */
  title: string
  /** Says what goes away and what stays. */
  children: ReactNode
  /** Repeats what happens, such as “Delete segment”. */
  deleteLabel: string
  /** The way out, such as “Keep it”. */
  keepLabel?: string
  /** Ask to type this first. For deleting a lot at once. */
  typeToConfirm?: string
  busy?: boolean
}

export function DeleteDialog({
  open,
  onClose,
  onDelete,
  title,
  children,
  deleteLabel,
  keepLabel,
  typeToConfirm,
  busy,
}: DeleteDialogProps) {
  const [typed, setTyped] = useState('')
  const text = useText()
  const ready = !typeToConfirm || typed.trim() === typeToConfirm
  return (
    <Dialog
      open={open}
      onClose={onClose}
      onSubmit={() => ready && !busy && onDelete()}
      title={title}
      intro={children}
      icon={TrashIcon}
      tone="bad"
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {keepLabel ?? text.keepIt}
          </Button>
          <Button
            kind="danger"
            icon={typeToConfirm ? TrashIcon : undefined}
            disabled={!ready}
            busy={busy}
          >
            {deleteLabel}
          </Button>
        </>
      }
    >
      {typeToConfirm && (
        <Field
          label={text.typeToGoOn(typeToConfirm)}
          autoComplete="off"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
      )}
    </Dialog>
  )
}
