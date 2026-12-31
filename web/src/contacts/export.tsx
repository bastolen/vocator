import { useEffect, useRef, useState } from 'react';

import { ApiError, callApi } from '@vocator/plugin-kit/screen';
import {
  Button,
  ChoicesField,
  Content,
  Dialog,
  Notice,
  Radios,
  SelectField,
  Stack,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { useStandardTitle } from '../fields/groups.ts';
import { fieldWords } from '../fields/words.ts';
import { useExportFormats } from '../plugin-parts.tsx';
import { saveFile, today } from '../save-file.ts';
import { useShownTitle } from '../scores/use-scores.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { columnOfScore } from './columns.tsx';
import { stopWords } from './contactable-words.ts';
import { exportWords } from './export-words.ts';
import { useAbout, type Target } from './use-bulk.ts';
import { useAboutContacts, type AboutContacts, type Search } from './use-contacts.ts';
import { contactWords } from './words.ts';

/** What goes in the file for a field with options. */
type Options = 'labels' | 'values' | 'both';

/** What people start with, together with the columns that they see in the list. */
const atFirst = ['vocatorId', 'firstName', 'lastName', 'email'];

interface Props {
  target: Target;
  /** How many contacts someone chose. */
  selected: number;
  /** The order of the list. */
  order?: Pick<Search, 'sort' | 'down'>;
  /** The columns of the list. */
  shown?: string[];
  /** What the file is about, for its name. */
  name: string;
  onClose: () => void;
}

/** Chooses what goes in a file, and downloads it. */
export function ExportDialog(props: Props) {
  const text = useWords(exportWords);
  const about = useAboutContacts();
  if (about.data) {
    return <Export {...props} about={about.data} />;
  }
  return (
    <Dialog open width="medium" title={text.title} onClose={props.onClose}>
      <Content {...about} kind="form">
        {() => null}
      </Content>
    </Dialog>
  );
}

/** Everything that someone can put in the file, in the order of the file. */
function useExportColumns({ fields, maySeeSensitive, scores = [] }: AboutContacts) {
  const text = useWords(exportWords);
  const contact = useWords(contactWords);
  const stops = useWords(stopWords);
  const field = useWords(fieldWords);
  const standardTitle = useStandardTitle();
  const shown = useShownTitle();
  return [
    { id: 'vocatorId', title: text.vocatorId, hint: text.vocatorIdHint },
    { id: 'firstName', title: standardTitle('first_name') },
    { id: 'lastName', title: standardTitle('last_name') },
    { id: 'email', title: standardTitle('email') },
    { id: 'phone', title: standardTitle('phone') },
    { id: 'externalId', title: standardTitle('external_id') },
    { id: 'tags', title: contact.tags },
    { id: 'owner', title: contact.owner },
    { id: 'activity', title: contact.lastActivity },
    { id: 'unsubscribed', title: stops.unsubscribed },
    { id: 'unsubscribedReason', title: stops.unsubscribedReason },
    { id: 'blocked', title: stops.blocked },
    { id: 'blockedReason', title: stops.blockedReason },
    { id: 'added', title: contact.added },
    ...scores.flatMap((score) => {
      const title = shown(score.title);
      return [
        { id: columnOfScore(score), title },
        // The list shows both in one column.
        { id: `level:${score.name}`, title: text.level(title), with: columnOfScore(score) },
      ];
    }),
    ...fields
      .filter(({ sensitive }) => !sensitive || maySeeSensitive)
      .map(({ name, title, type, sensitive }) => ({
        ...{ id: `field:${name}`, title, sensitive },
        hint: sensitive ? field.sensitive : undefined,
        hasOptions: type === 'choice' || type === 'choices',
      })),
  ] as {
    id: string;
    title: string;
    hint?: string;
    sensitive?: boolean;
    hasOptions?: boolean;
    /** The column of the list that shows this too. */
    with?: string;
  }[];
}

/** The dialog to download contacts: the format, the columns, and how to write options. */
function Export({ about, order, shown = [], name, ...props }: Props & { about: AboutContacts }) {
  const { target, onClose } = props;
  const text = useWords(exportWords);
  const own = useWords(words);
  const field = useWords(fieldWords);
  const { number } = useLanguage();
  const { total, intro } = useAbout(props, 'export');
  const formats = useExportFormats();
  const [format, setFormat] = useState('csv');
  const plugin = formats.find(({ id }) => id === format);
  const all = useExportColumns(about);
  const possible = all.filter(({ sensitive }) => !(plugin && sensitive));
  const [chosen, setChosen] = useState(() =>
    all
      // Those only go along when someone chooses them.
      .filter(
        ({ id, sensitive, with: other = id }) =>
          !sensitive && [...atFirst, ...shown].includes(other),
      )
      .map(({ id }) => id),
  );
  const columns = possible.filter(({ id }) => chosen.includes(id));
  const everything = columns.length === possible.length;
  const [options, setOptions] = useState<Options>('labels');
  const [tried, setTried] = useState(false);
  const { busy, run, problem } = useTask();
  const box = useRef<HTMLDivElement>(null);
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
    if (!total) {
      return;
    }
    if (!columns.length) {
      setTried(true);
      return box.current?.querySelector('button')?.focus();
    }
    const json = {
      ...{ target, order, yes: field.yes, no: field.no },
      ...(plugin && { format }),
      columns: columns.flatMap(({ id, title, hasOptions }) => {
        const value = { id, title: options === 'both' ? text.valueOf(title) : title, value: true };
        if (!hasOptions || options === 'labels') {
          return [{ id, title }];
        }
        return options === 'both' ? [{ id, title }, value] : [value];
      }),
    };
    const shown = number(total);
    const reason = { text: text.reason(total, shown), action: text.download(total, shown) };
    void run(async () => {
      const response = await callApi('/contacts/export', { json, reason, signal: stop.signal });
      const file = await response.blob().catch(() => {
        throw new ApiError(text.failed, 0);
      });
      if (stop.signal.aborted) {
        return;
      }
      saveFile(file, `${name} ${today()}.${plugin?.extension ?? 'csv'}`);
      toast({ title: text.done });
      onClose();
    });
  }

  return (
    <Dialog
      open
      width="medium"
      onClose={onClose}
      onSubmit={download}
      title={text.title}
      intro={<span role="status">{busy ? text.busy : intro}</span>}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy} disabled={!total}>
            {total ? text.download(total, number(total)) : text.export}
          </Button>
        </>
      }
    >
      <Stack>
        {problem && <Notice tone="bad" title={problem} />}
        {formats.length > 0 && (
          <SelectField
            label={text.format}
            hint={plugin && all.some(({ sensitive }) => sensitive) ? text.notForPlugins : undefined}
            value={format}
            onChange={setFormat}
            options={[
              { value: 'csv', label: text.csv },
              ...formats.map(({ id, title, pluginName }) => ({
                ...{ value: id, label: own.fromPlugin(title, pluginName) },
              })),
            ]}
          />
        )}
        <div ref={box}>
          <ChoicesField
            label={text.columns}
            error={tried && !columns.length ? text.columnsNeeded : undefined}
            values={columns.map(({ id }) => id)}
            options={possible.map(({ id, title, hint }) => ({
              value: id,
              label: title,
              detail: hint,
            }))}
            onChange={setChosen}
          />
          <Button
            type="button"
            kind="quiet"
            size="small"
            className="-ms-[11px] mt-1"
            onClick={() => setChosen(everything ? [] : possible.map(({ id }) => id))}
          >
            {everything ? text.noColumns : text.allColumns}
          </Button>
        </div>
        {columns.some(({ hasOptions }) => hasOptions) && (
          <Radios<Options>
            label={text.choices}
            value={options}
            onChange={setOptions}
            detailBeside
            options={[
              { value: 'labels', label: text.labels, detail: text.labelsHint },
              { value: 'values', label: text.values, detail: text.valuesHint },
              { value: 'both', label: text.both, detail: text.bothHint },
            ]}
          />
        )}
        <p className="text-text-muted">{text.inTimeline}</p>
      </Stack>
    </Dialog>
  );
}
