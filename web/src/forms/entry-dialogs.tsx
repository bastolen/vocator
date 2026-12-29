import { useEffect, useRef, useState } from 'react';

import { api, ApiError, callApi } from '@vocator/plugin-kit/screen';
import {
  Button,
  ChoicesField,
  Dialog,
  Notice,
  SelectField,
  Stack,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { exportWords } from '../contacts/export-words.ts';
import { saveFile, today } from '../save-file.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { entryWords } from './entry-words.ts';

interface Column {
  id: string;
  title: string;
}

/** Chooses what goes in a file with the entries of the list, and downloads it. */
export function ExportEntries({
  form,
  name,
  total,
  columns: possible,
  shown,
  search,
  onClose,
}: {
  form: string;
  name: string;
  total: number;
  /** Everything that can go in the file. */
  columns: Column[];
  /** The columns of the list. */
  shown: string[];
  search: Record<string, unknown>;
  onClose: () => void;
}) {
  const text = useWords(entryWords);
  const files = useWords(exportWords);
  const own = useWords(words);
  const { number } = useLanguage();
  const { busy, run, problem } = useTask();
  const [chosen, setChosen] = useState(() => ['sent', ...shown]);
  const [tried, setTried] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const columns = possible.filter(({ id }) => chosen.includes(id));
  const everything = columns.length === possible.length;
  const [stop] = useState(() => new AbortController());
  // Closing the dialog also stops the download. React runs this twice while developing.
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
      setTimeout(() => here.current || stop.abort());
    };
  }, [stop]);

  function download() {
    if (!columns.length) {
      setTried(true);
      return box.current?.querySelector('button')?.focus();
    }
    const count = number(total);
    const reason = { text: text.downloadReason(total, count), action: text.download(total, count) };
    const json = { ...search, columns, yes: text.yes, no: text.no };
    void run(async () => {
      const response = await callApi(`/forms/${form}/entries/export`, {
        ...{ json, reason, signal: stop.signal },
      });
      const file = await response.blob().catch(() => {
        throw new ApiError(files.failed, 0);
      });
      if (stop.signal.aborted) {
        return;
      }
      saveFile(file, `${name} ${today()}.csv`);
      toast({ title: files.done });
      onClose();
    });
  }

  return (
    <Dialog
      open
      width="medium"
      onClose={onClose}
      onSubmit={download}
      title={text.exportTitle}
      intro={<span role="status">{busy ? files.busy : text.exportText(total, number(total))}</span>}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{text.download(total, number(total))}</Button>
        </>
      }
    >
      <Stack>
        {problem && <Notice tone="bad" title={problem} />}
        <div ref={box}>
          <ChoicesField
            label={text.columns}
            error={tried && !columns.length ? files.columnsNeeded : undefined}
            values={columns.map(({ id }) => id)}
            options={possible.map(({ id, title }) => ({ value: id, label: title }))}
            onChange={setChosen}
          />
          <Button
            type="button"
            kind="quiet"
            size="small"
            className="-ms-[11px] mt-1"
            onClick={() => setChosen(everything ? [] : possible.map(({ id }) => id))}
          >
            {everything ? files.noColumns : files.allColumns}
          </Button>
        </div>
        <p className="text-text-muted">{text.exportHint}</p>
      </Stack>
    </Dialog>
  );
}

/** What most people choose. The API takes any number of days. */
const usualDays = [30, 90, 180, 365, 730];

/** After how many days the entries of a form are deleted. */
export function KeepEntries({
  form,
  days: first,
  onClose,
  onDone,
}: {
  form: string;
  days: number | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const text = useWords(entryWords);
  const own = useWords(words);
  const { busy, run, problem } = useTask();
  const [days, setDays] = useState(first);
  const all = [...new Set([...usualDays, ...(first ? [first] : [])])].sort((a, b) => a - b);
  const save = () =>
    run(async () => {
      await api(`/forms/${form}/entries/keep`, { method: 'PUT', json: { days } });
      toast({ title: text.keepDone });
      onDone();
    });
  return (
    <Dialog
      open
      onClose={onClose}
      onSubmit={save}
      title={text.keep}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{text.save}</Button>
        </>
      }
    >
      <Stack>
        {problem && <Notice tone="bad" title={problem} />}
        <p>{text.keepText}</p>
        <SelectField
          label={text.keepFor}
          options={[
            { value: '', label: text.keepAlways },
            ...all.map((count) => ({ value: String(count), label: text.keepDays(count) })),
          ]}
          value={String(days ?? '')}
          onChange={(value) => setDays(value ? Number(value) : null)}
        />
      </Stack>
    </Dialog>
  );
}
