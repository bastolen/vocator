import { useState } from 'react';

import { api } from '@vocator/plugin-kit/screen';
import { Button, DeleteDialog, Notice, TextArea, toast, useWords } from '@vocator/ui-kit';

import { FormScreen, useKeepTyped } from '../form-screen.tsx';
import { useQuickTask, useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { timelineWords } from './timeline-words.ts';

interface Props {
  contactId: string;
  onClose: () => void;
  onDone: () => void;
}

/** The server has the same number. */
const mostText = 10_000;

/** Writes a note, or changes the one that is given. */
export function NoteForm({
  contactId,
  note,
  onClose,
  onDone,
}: Props & { note?: { id: string; note: string | null } }) {
  const text = useWords(timelineWords);
  const own = useWords(words);
  const before = note?.note ?? '';
  const [value, setValue] = useState(before);
  const [empty, setEmpty] = useState(false);
  const { busy, run, problem } = useTask();
  const changed = value.trim() !== before;
  const typed = useKeepTyped(changed);
  const close = () => typed.close(onClose);

  async function save() {
    if (!value.trim()) {
      return setEmpty(true);
    }
    const path = `/contacts/${contactId}/notes`;
    const json = { text: value };
    const saved = await run(async () => {
      if (!note) {
        await api(path, { json });
      } else if (changed) {
        await api(`${path}/${note.id}`, { method: 'PATCH', json });
      }
    });
    if (!saved) {
      return;
    }
    typed.saved();
    toast({ title: own.saved });
    onDone();
  }

  return (
    <FormScreen
      question={typed.question}
      onClose={close}
      onSubmit={save}
      title={note ? text.editNote : text.writeNote}
      actions={
        <>
          <Button type="button" kind="second" onClick={close}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{own.save}</Button>
        </>
      }
    >
      {problem && <Notice tone="bad" title={problem} />}
      <TextArea
        autoFocus
        name="note"
        label={text.note}
        hint={text.noteHint}
        rows={8}
        maxLength={mostText}
        value={value}
        error={empty && !value.trim() ? text.noteEmpty : undefined}
        onChange={({ target }) => setValue(target.value)}
      />
    </FormScreen>
  );
}

export function DeleteNote({ contactId, noteId, onClose, onDone }: Props & { noteId: string }) {
  const text = useWords(timelineWords);
  const own = useWords(words);
  const quickly = useQuickTask();
  const [busy, setBusy] = useState(false);
  return (
    <DeleteDialog
      open
      busy={busy}
      onClose={onClose}
      title={text.deleteQuestion}
      deleteLabel={text.deleteNote}
      keepLabel={own.cancel}
      onDelete={async () => {
        setBusy(true);
        await quickly(async () => {
          await api(`/contacts/${contactId}/notes/${noteId}`, { method: 'DELETE' });
          toast({ title: text.noteDeleted });
          onDone();
        });
        setBusy(false);
      }}
    >
      {text.deleteText}
    </DeleteDialog>
  );
}
