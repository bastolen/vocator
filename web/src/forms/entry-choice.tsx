import { useDeferredValue, useEffect, useState } from 'react';

import { api, useApi } from '@vocator/plugin-kit/screen';
import { ChoiceField, SelectField, useLanguage, useWords } from '@vocator/ui-kit';

import type { ShownAnswer } from '../../../server/src/form-entries.ts';
import { entryWords } from './entry-words.ts';

interface Row {
  id: string;
  createdAt: string;
  answers: ShownAnswer[];
  contact: { id: string; name: string } | null;
}

/** Finds an entry: first the form, and then who sent it. Without a form, there is nothing to fill in. */
export function EntryChoice({
  onChange,
  error,
}: {
  onChange: (entry: string | undefined, isReady: boolean) => void;
  error?: string;
}) {
  const text = useWords(entryWords);
  const { date } = useLanguage();
  const { data: forms } = useApi<{ id: string; name: string; entries: number }[]>('/forms');
  const [form, setForm] = useState('');
  const [entry, setEntry] = useState<{ value: string; label: string }>();
  const [query, setQuery] = useState('');
  const wanted = useDeferredValue(query);
  const [rows, setRows] = useState<Row[]>([]);
  useEffect(() => {
    if (!form) {
      return;
    }
    const stop = new AbortController();
    const { signal } = stop;
    api<{ entries: Row[] }>(`/forms/${form}/entries/search`, {
      json: { query: wanted },
      signal,
    }).then(
      ({ entries }) => !signal.aborted && setRows(entries),
      () => !signal.aborted && setRows([]),
    );
    return () => stop.abort();
  }, [form, wanted]);

  const filled = forms?.filter(({ entries }) => entries > 0) ?? [];
  if (!filled.length) {
    return null;
  }
  const options = rows.map(({ id, createdAt, contact, answers }) => {
    const at = date(createdAt, { dateStyle: 'medium', timeStyle: 'short' });
    // Without a contact that this person may see, the first text says most.
    const first = answers.find(({ value }) => typeof value === 'string' && value)?.value as string;
    const label = contact?.name ?? first;
    return label ? { value: id, label, detail: at } : { value: id, label: at };
  });
  return (
    <>
      <SelectField
        label={text.answersOf}
        hint={form ? undefined : text.answersOfHint}
        height={44}
        value={form}
        onChange={(form) => {
          setForm(form);
          setRows([]);
          setEntry(undefined);
          onChange(undefined, !form);
        }}
        options={[
          { value: '', label: text.examples },
          ...filled.map(({ id, name }) => ({ value: id, label: name })),
        ]}
      />
      {form && (
        <ChoiceField
          key={form}
          label={text.oneEntry}
          hint={text.oneEntryHint}
          error={error}
          placeholder={text.findEntry}
          options={options}
          value={entry?.value ?? ''}
          chosen={entry}
          onSearch={setQuery}
          onChange={(id) => {
            setEntry(options.find(({ value }) => value === id));
            onChange(id, true);
          }}
        />
      )}
    </>
  );
}
