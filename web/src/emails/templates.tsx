import { useState } from 'react';

import { api } from '@vocator/plugin-kit/screen';
import { Button, DeleteDialog, Dialog, Field, toast, useWords } from '@vocator/ui-kit';

import { themeWords } from '../settings/theme-words.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import type { Draft } from './draft.ts';
import { emailWords } from './words.ts';

/** A template that someone saved from an email. */
export interface Saved {
  id: string;
  name: string;
  theme: string | null;
  /** The id of its theme, or `null` for the look of Vocator itself. */
  usedTheme: string | null;
  themeIsDeleted: boolean;
  maker: string | null;
  mayDelete: boolean;
}

/** The theme of a template and who saved it. The names stay in one piece, also from right to left. */
export const savedDetail = (text: typeof themeWords.en, { theme, maker }: Saved) =>
  text.savedDetail(`\u2068${theme ?? 'Vocator'}\u2069`, maker ? `\u2068${maker}\u2069` : undefined);

export function SaveTemplate({
  id,
  name: emailName,
  draft,
  onClose,
}: {
  id: string;
  name: string;
  /** When the email is open. Then the template is what is on the screen. */
  draft?: Draft;
  onClose: () => void;
}) {
  const text = useWords(emailWords);
  const own = useWords(words);
  const [name, setName] = useState(emailName);
  const { busy, run, problem } = useTask();
  const save = () =>
    run(async () => {
      // When the draft cannot be saved, the page behind this says why.
      if (draft && !(await draft.flush())) {
        return onClose();
      }
      const json = { email: id, name, revision: draft?.get().revision };
      await api('/templates', { json });
      toast({ title: text.templateSaved(name.trim()) });
      onClose();
    });
  return (
    <Dialog
      large
      open
      onClose={onClose}
      onSubmit={save}
      title={text.saveTemplate}
      intro={text.saveTemplateText}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{text.saveTemplate}</Button>
        </>
      }
    >
      <Field
        label={text.name}
        hint={text.templateNameHint}
        error={problem}
        autoComplete="off"
        height={44}
        maxLength={200}
        autoFocus
        required
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
    </Dialog>
  );
}

export function DeleteTemplate({
  template: { id, name },
  onClose,
  onDone,
}: {
  template: Saved;
  onClose: () => void;
  onDone: () => void;
}) {
  const text = useWords(themeWords);
  const own = useWords(words);
  const { busy, run, problem } = useTask();
  const remove = async () => {
    if (!(await run(() => api(`/templates/${id}`, { method: 'DELETE' })))) {
      return;
    }
    toast({ title: own.deleted(name) });
    onDone();
  };
  return (
    <DeleteDialog
      open
      busy={busy}
      onClose={onClose}
      onDelete={remove}
      title={own.deleteQuestion(name)}
      deleteLabel={text.deleteTemplate}
    >
      {problem ?? text.deleteTemplateText}
    </DeleteDialog>
  );
}
