import type { ReactNode } from 'react';

import { Button, Dialog, Notice, toast, useWords } from '@vocator/ui-kit';

import { words } from '../words.ts';

/** A setting while someone changes it. Its fields can also stand in another form. */
export interface SettingDraft {
  fields: ReactNode;
  /** Whether there is nothing to save. */
  isSame: boolean;
  busy: boolean;
  /** What went wrong, when no field says it. */
  problem?: string;
  /** Says whether it worked. */
  save: () => Promise<boolean>;
}

/** Changes one setting. Render it only while it is open, so it starts with what is saved. */
export function SettingDialog({
  title,
  intro,
  draft: { fields, isSame, busy, problem, save },
  onClose,
  onSaved,
}: {
  title: string;
  intro?: string;
  draft: SettingDraft;
  onClose: () => void;
  onSaved: () => void;
}) {
  const text = useWords(words);

  async function submit() {
    if (isSame) {
      return onClose();
    }
    if (await save()) {
      toast({ title: text.saved });
      onClose();
      onSaved();
    }
  }

  return (
    <Dialog
      large
      open
      title={title}
      intro={intro}
      onClose={onClose}
      onSubmit={() => void submit()}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {text.cancel}
          </Button>
          <Button busy={busy}>{text.save}</Button>
        </>
      }
    >
      {problem && <Notice tone="bad" title={problem} />}
      {fields}
    </Dialog>
  );
}
