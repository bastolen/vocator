import { TrashIcon, XIcon } from '@phosphor-icons/react';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';

import { Button, IconButton } from './actions.tsx';
import { cx, IconTile, type Icon, type Tone } from './base.tsx';
import { Field } from './fields.tsx';
import { useText } from './language.tsx';
import { floating } from './menus.tsx';

/** In pixels, on a screen with room for it. */
const widths = { small: 480, medium: 680, wide: 880 };
export type DialogWidth = keyof typeof widths;

export interface DialogProps {
  open: boolean;
  /** Called on Escape, on a click outside and on the close button. It stays while `open` does. */
  onClose: () => void;
  /** Asks the question or names the task. */
  title: string;
  /** One or two sentences under the title. */
  intro?: ReactNode;
  icon?: Icon;
  tone?: Tone | 'wine';
  /** Fills the top on wine, for example with a `Flow`. Only for going live. */
  top?: ReactNode;
  /** Buttons, with the main one last. */
  actions?: ReactNode;
  /** For a task instead of a question: more room, and "Cancel" is the only way out you see. */
  large?: boolean;
  /**
   * `small` for a question, `medium` for a form or a list, and `wide` for something to look at, such
   * as pictures or code. A `large` one is `medium` when you leave this out, and others are `small`.
   */
  width?: DialogWidth;
  /** Makes the dialog a form, so Enter works too. */
  onSubmit?: () => void;
  children?: ReactNode;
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
  large,
  width = large ? 'medium' : 'small',
  onSubmit,
  children,
}: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const text = useText();

  useEffect(() => {
    const own = dialog.current;
    if (!open) {
      own?.close();
      return;
    }
    if (!own) {
      return;
    }
    own.toggleAttribute('data-opening', true);
    own.showModal();
    const opened = setTimeout(() => own.removeAttribute('data-opening'), 100);
    // The browser scrolls to all of what gets the focus. When that is high, the title is out of sight,
    // so the dialog goes back to its top if that still shows where it begins.
    const { top } = (document.activeElement ?? own).getBoundingClientRect();
    if (top - own.getBoundingClientRect().top + own.scrollTop > own.clientHeight / 2) {
      return () => clearTimeout(opened);
    }
    own.scrollTop = 0;
    // Safari only scrolls a moment later.
    const timer = setTimeout(() => (own.scrollTop = 0));
    return () => {
      clearTimeout(opened);
      clearTimeout(timer);
    };
  }, [open]);

  // Closing gives the focus back to the button that opened it. That also has to happen when the
  // screen takes the whole dialog away instead of closing it.
  useLayoutEffect(() => {
    const element = dialog.current;
    return () => element?.close();
  }, []);

  const inside = (
    <>
      {children && (
        <div className={cx('flex flex-col', large ? 'mt-[22px] gap-5' : 'mt-[18px] gap-4')}>
          {children}
        </div>
      )}
      {actions && (
        <div className="mt-6 flex flex-wrap items-center justify-end gap-2 max-sm:flex-col-reverse max-sm:items-stretch">
          {actions}
        </div>
      )}
    </>
  );

  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Escape closes it
    <dialog
      ref={dialog}
      data-surface="white"
      aria-labelledby={id}
      aria-describedby={intro ? `${id}-intro` : undefined}
      // `onClose` decides whether it closes, so it can ask something first. Escape closes what is open
      // inside before that, such as a list of choices.
      onKeyDown={(event) => {
        const { target, currentTarget: own } = event;
        if (event.key !== 'Escape' || event.defaultPrevented) {
          return;
        }
        if ((target as Element).closest('dialog') !== own || own.querySelector(':popover-open')) {
          return;
        }
        event.preventDefault();
        onClose();
      }}
      // The back gesture of a phone. A field for a file has this event too.
      onCancel={(event) => {
        if (event.target !== event.currentTarget) {
          return;
        }
        event.preventDefault();
        onClose();
      }}
      // A browser can also close it without asking. Then it comes back first, so a question about it is
      // on top. This event comes a moment late, when it may already be open again.
      onClose={(event) => {
        const { target, currentTarget: own } = event;
        if (target !== own || own.open || !open) {
          return;
        }
        own.showModal();
        onClose();
      }}
      onClick={(event) => event.target === event.currentTarget && onClose()}
      className={cx(
        floating,
        'm-auto w-(--width) max-w-[calc(100vw-32px)] overflow-y-auto p-0',
        'max-sm:mt-auto max-sm:mb-0 max-sm:w-full max-sm:max-w-full max-sm:rounded-t-[18px] max-sm:rounded-b-none',
        'max-sm:max-h-[calc(100dvh-48px)] max-sm:pb-[env(safe-area-inset-bottom)]',
        // Not on an iPhone. It scrolls to the field that gets the focus while the dialog is still on its
        // way up, and then that field ends up above the screen. Only iOS knows this property.
        'max-sm:not-supports-[-webkit-touch-callout:none]:open:animate-[slide-up_0.25s_ease-out]',
      )}
      style={{ '--width': `${widths[width]}px` } as CSSProperties}
    >
      {top && (
        <div data-surface="wine" className="grid place-items-center px-[30px] py-6">
          {top}
        </div>
      )}
      <div
        className={cx(
          'relative max-sm:px-5',
          large ? 'px-9 pt-8 pb-[30px]' : 'px-[30px] pt-7 pb-[26px]',
        )}
      >
        {icon && (
          <div className={large ? 'mb-5' : 'mb-[18px]'}>
            <IconTile icon={icon} tone={tone} size={large ? 48 : 46} />
          </div>
        )}
        <h2
          id={id}
          className={cx(
            'font-display font-bold tracking-[-0.012em] rtl:tracking-normal',
            large ? 'text-[30px] leading-9' : 'pe-8 text-heading',
          )}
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
              event.preventDefault();
              onSubmit();
            }}
          >
            {inside}
          </form>
        ) : (
          inside
        )}
        {!large && (
          <IconButton
            icon={XIcon}
            label={text.close}
            onClick={onClose}
            className="absolute! end-4 top-4"
          />
        )}
      </div>
    </dialog>
  );
}

export interface DeleteDialogProps {
  open: boolean;
  onClose: () => void;
  onDelete: () => void;
  /** Such as “Delete “Test list 2”?” */
  title: string;
  /** Says what goes away and what stays. */
  children: ReactNode;
  /** Repeats what happens, such as “Delete segment”. */
  deleteLabel: string;
  /** The way out, such as “Keep it”. */
  keepLabel?: string;
  /** Ask to type this first. For deleting a lot at once. */
  typeToConfirm?: string;
  busy?: boolean;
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
  const [typed, setTyped] = useState('');
  const text = useText();
  const ready = !typeToConfirm || typed.trim() === typeToConfirm;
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
  );
}
