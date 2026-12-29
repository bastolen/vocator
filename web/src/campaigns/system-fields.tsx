import { PlusIcon, TrashIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { api } from '@vocator/plugin-kit/screen';
import {
  Button,
  Field,
  IconButton,
  MergeTextField,
  Notice,
  PasswordField,
  SelectField,
  Switch,
  useWords,
} from '@vocator/ui-kit';

import { systemMethods, type SystemSettings } from '../../../server/src/campaign-content.ts';
import { sure } from '../sure.ts';
import { useTask } from '../use-task.ts';
import { useSources } from './action-fields.tsx';
import { systemWords } from './system-words.ts';

interface Props {
  settings: SystemSettings;
  onChange: (change: Partial<SystemSettings>) => void;
}
type Header = SystemSettings['headers'][number];

/** What "Tell a system" sends, and to which address. */
export function SystemFields({ settings, onChange }: Props) {
  const text = useWords(systemWords);
  const sources = useSources();
  const { method, address, headers, format, content } = settings;
  const put = (index: number, change: Partial<Header>) =>
    onChange({ headers: headers.with(index, { ...sure(headers[index]), ...change }) });
  return (
    <>
      <SelectField
        label={text.method}
        options={systemMethods.map((method) => ({ value: method, label: method }))}
        value={method}
        onChange={(method) => onChange({ method: method as SystemSettings['method'] })}
      />
      <MergeTextField
        code
        label={text.address}
        hint={text.addressHint}
        fields={sources}
        value={address}
        onChange={(address) => onChange({ address })}
      />
      {method !== 'GET' && (
        <>
          <SelectField
            label={text.format}
            hint={format === 'text' ? text.textHint : undefined}
            options={(['json', 'text'] as const).map((value) => ({
              ...{ value, label: text.formats[value] },
            }))}
            value={format}
            onChange={(format) => onChange({ format: format as SystemSettings['format'] })}
          />
          <MergeTextField
            multiline
            code
            label={text.content}
            hint={format === 'json' ? text.jsonHint : text.contentHint}
            fields={sources}
            value={content}
            onChange={(content) => onChange({ content })}
          />
        </>
      )}
      {headers.length > 0 && (
        <ul aria-label={text.headers} className="flex flex-col gap-3">
          {headers.map((header, index) => (
            // eslint-disable-next-line react/no-array-index-key -- A row has nothing of its own that stays the same while someone types.
            <li key={index} className="flex flex-col gap-4 rounded-control bg-surface-tint p-4">
              <div className="flex items-end gap-2">
                <div className="min-w-0 grow">
                  <Field
                    dir="ltr"
                    label={text.name}
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={100}
                    value={header.name}
                    onChange={({ target }) => put(index, { name: target.value })}
                  />
                </div>
                <IconButton
                  type="button"
                  icon={TrashIcon}
                  label={text.removeHeader(
                    header.name ? `\u2068${header.name}\u2069` : text.aHeader,
                  )}
                  onClick={() => onChange({ headers: headers.toSpliced(index, 1) })}
                />
              </div>
              <HeaderValue
                key={header.secret ?? 'open'}
                {...{ header, address, sources }}
                onChange={(change) => put(index, change)}
              />
            </li>
          ))}
        </ul>
      )}
      <Button
        type="button"
        kind="second"
        icon={PlusIcon}
        className="self-start"
        disabled={headers.length >= 20}
        onClick={() => onChange({ headers: [...headers, { name: '', value: [] }] })}
      >
        {text.addHeader}
      </Button>
      <p className="text-text-muted">{text.answer}</p>
    </>
  );
}

/** A value that everyone may read, or a key that nobody can read again after someone saved it. */
function HeaderValue({
  header,
  address,
  sources,
  onChange,
}: {
  header: Header;
  address: SystemSettings['address'];
  sources: ReturnType<typeof useSources>;
  onChange: (change: Partial<Header>) => void;
}) {
  const text = useWords(systemWords);
  const [isSecret, setSecret] = useState(Boolean(header.secret));
  const [value, setValue] = useState('');
  const { busy, run, problem, clear } = useTask();

  const save = () =>
    run(async () => {
      const { id } = await api<{ id: string }>('/campaigns/secrets', {
        ...{ method: 'POST', json: { value, address } },
      });
      onChange({ secret: id, value: [] });
    });

  return (
    <>
      <Switch
        label={text.secret}
        hint={text.secretHint}
        on={isSecret}
        onChange={(checked) => {
          setSecret(checked);
          setValue('');
          clear();
          onChange({ secret: undefined, value: [] });
        }}
      />
      {!isSecret ? (
        <MergeTextField
          code
          label={text.value}
          fields={sources}
          value={header.value}
          onChange={(value) => onChange({ value })}
        />
      ) : header.secret ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-text-muted">{text.secretSaved}</p>
          <Button type="button" kind="second" onClick={() => onChange({ secret: undefined })}>
            {text.replaceSecret}
          </Button>
        </div>
      ) : (
        <>
          <PasswordField
            label={text.value}
            hint={text.valueHint}
            autoComplete="off"
            maxLength={5000}
            value={value}
            onChange={({ target }) => {
              clear();
              setValue(target.value);
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || !value.trim()) {
                return;
              }
              event.preventDefault();
              void save();
            }}
          />
          {problem && <Notice tone="bad">{problem}</Notice>}
          <Button
            type="button"
            kind="second"
            className="self-start"
            busy={busy}
            disabled={!value.trim()}
            onClick={save}
          >
            {text.saveSecret}
          </Button>
        </>
      )}
    </>
  );
}
