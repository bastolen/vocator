import { useState } from 'react';

import { api, useApi } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  Dialog,
  Field,
  FileField,
  Notice,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import type { MediaUses } from '../../../server/src/media-uses.ts';
import { acceptAll, useUpload, type LibraryFile } from '../pictures/use-upload.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { isolate } from './file-parts.tsx';
import { countSent, countUses, Uses } from './uses.tsx';
import { libraryWords } from './words.ts';

interface Props {
  file: LibraryFile;
  onClose: () => void;
}

export function UploadDialog({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone: (file: LibraryFile) => void;
}) {
  const text = useWords(libraryWords);
  const own = useWords(words);
  const { progress, upload, problem } = useUpload(onDone);
  return (
    <Dialog
      open
      onClose={onClose}
      title={text.uploadFile}
      actions={
        <Button type="button" kind="second" onClick={onClose}>
          {own.cancel}
        </Button>
      }
    >
      <FileField
        label={text.choose}
        hint={text.hint}
        error={problem}
        accept={acceptAll}
        progress={progress}
        onFile={upload}
      />
    </Dialog>
  );
}

/** The name, and what a picture says to someone who does not see it. */
export function EditFile({
  file,
  onClose,
  onDone,
}: Props & { onDone: (change: Pick<LibraryFile, 'name' | 'alt'>) => void }) {
  const text = useWords(libraryWords);
  const own = useWords(words);
  const [name, setName] = useState(file.name);
  const [alt, setAlt] = useState(file.alt);
  const [tried, setTried] = useState(false);
  const { busy, run, problem } = useTask();

  async function save() {
    setTried(true);
    const change = { name: name.trim(), alt: alt.trim() };
    if (!change.name) {
      return;
    }
    if (await run(() => api(`/files/${file.id}`, { method: 'PUT', json: change }))) {
      onDone(change);
    }
  }

  return (
    <Dialog
      width="medium"
      open
      onClose={onClose}
      onSubmit={save}
      title={text.editTitle}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{own.save}</Button>
        </>
      }
    >
      <Field
        label={own.name}
        hint={text.nameHint}
        error={problem ?? (tried && !name.trim() ? text.nameEmpty : undefined)}
        autoComplete="off"
        maxLength={200}
        value={name}
        onChange={({ target }) => setName(target.value)}
      />
      {file.type !== 'pdf' && (
        <Field
          label={text.alt}
          hint={text.altHint}
          autoComplete="off"
          maxLength={500}
          value={alt}
          onChange={({ target }) => setAlt(target.value)}
        />
      )}
    </Dialog>
  );
}

/** Says first what has the file, because those places miss it afterwards. */
export function DeleteFile({ file, onClose, onDone }: Props & { onDone: () => void }) {
  const text = useWords(libraryWords);
  const own = useWords(words);
  const uses = useApi<MediaUses>(`/files/${file.id}/uses`);
  const { busy, run, problem } = useTask();
  const remove = async () => {
    if (await run(() => api(`/files/${file.id}`, { method: 'DELETE' }))) {
      onDone();
    }
  };
  return (
    <Dialog
      width="medium"
      open
      onClose={onClose}
      onSubmit={remove}
      title={own.deleteQuestion(isolate(file.name))}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button kind="danger" busy={busy} disabled={!uses.data}>
            {text.deleteFile}
          </Button>
        </>
      }
    >
      <Content {...uses} kind="text">
        {(uses) => (
          <div className="flex flex-col gap-3">
            <Uses uses={uses} />
            {countUses(uses) > 0 && <p>{text.deleteUsed}</p>}
            <p>{text.deleteText}</p>
          </div>
        )}
      </Content>
      {problem && <Notice tone="bad" title={problem} />}
    </Dialog>
  );
}

/** Gives the file another address, after saying what that does to the old one. */
export function HideFile({ file, onClose, onDone }: Props & { onDone: () => void }) {
  const text = useWords(libraryWords);
  const own = useWords(words);
  const { number } = useLanguage();
  const uses = useApi<MediaUses>(`/files/${file.id}/uses`);
  const { busy, run, problem } = useTask();
  const hidden = !file.hidden;
  const name = isolate(file.name);
  const save = async () => {
    const json = { hidden, note: text.hiddenNote(file.name) };
    if (await run(() => api(`/files/${file.id}/hidden`, { method: 'PUT', json }))) {
      toast({ title: hidden ? text.isHidden(name) : text.isShown(name) });
      onDone();
    }
  };
  return (
    <Dialog
      width="medium"
      open
      onClose={onClose}
      onSubmit={save}
      title={hidden ? text.hideTitle(name) : text.showTitle(name)}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy} disabled={!uses.data}>
            {hidden ? text.hide : text.show}
          </Button>
        </>
      }
    >
      <p>{hidden ? text.hideText : text.showText}</p>
      <p>{text.switchText}</p>
      <Content {...uses} kind="text">
        {(uses) => {
          const sent = countSent(uses);
          return (
            <div className="flex flex-col gap-3">
              {sent > 0 && <Notice tone="wait" title={text.sentAlready(sent, number(sent))} />}
              <Uses uses={uses} />
            </div>
          );
        }}
      </Content>
      {problem && <Notice tone="bad" title={problem} />}
    </Dialog>
  );
}
