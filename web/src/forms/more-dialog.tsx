import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { Button, Dialog, useWords } from '@vocator/ui-kit';

import { words } from '../words.ts';

/**
 * Next to the form there is little room, so what someone hardly ever changes is in a dialog. Every change
 * is on the form right away, and Undo takes it back.
 */
export function MoreDialog({
  label,
  name,
  about,
  error,
  button,
  title = button,
  intro,
  large,
  children,
}: {
  /** Above the button. */
  label?: ReactNode;
  /** To put the focus on the button when something in the dialog is wrong. */
  name?: string;
  /** What is in there now. */
  about?: ReactNode;
  error?: string;
  button: string;
  title?: string;
  intro?: string;
  large?: boolean;
  children: ReactNode;
}) {
  const { done } = useWords(words);
  const [open, setOpen] = useState(false);
  const onClose = () => setOpen(false);
  return (
    <div className="flex flex-col gap-2">
      {label && <span className="font-semibold">{label}</span>}
      {about && <p className="text-small wrap-anywhere text-text-muted">{about}</p>}
      {error && <p className="text-small text-danger">{error}</p>}
      <Button
        type="button"
        kind="second"
        data-name={name}
        className="self-start"
        onClick={() => setOpen(true)}
      >
        {button}
      </Button>
      {open &&
        createPortal(
          // Its keys are not for the form behind it.
          <div
            role="presentation"
            onKeyDown={(event) => event.stopPropagation()}
            className="contents"
          >
            <Dialog
              open
              {...{ large, onClose, title, intro }}
              actions={
                <Button type="button" onClick={onClose}>
                  {done}
                </Button>
              }
            >
              {children}
            </Dialog>
          </div>,
          document.body,
        )}
    </div>
  );
}
