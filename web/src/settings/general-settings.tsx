import { useState, type ReactNode } from 'react';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import { MergeTextField, RowsField, Switch, useWords, type TextPart } from '@vocator/ui-kit';
import { tagOf } from '@vocator/ui-kit/merge-tags';

import { mostWebsites, readWebsite } from '../../../server/src/form-place.ts';
import { mostHosts, readHost } from '../../../server/src/host-names.ts';
import { LineText, splitLine, unsubscribeLink } from '../../../server/src/unsubscribe-text.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { DraftRow } from './draft-row.tsx';
import {
  CountryField,
  TimeZoneField,
  useCountryName,
  zoneName,
  type Setting,
} from './general-fields.tsx';
import type { SettingDraft } from './setting-dialog.tsx';

/** The settings at `/general`. Each of them is on the page where it belongs. */
export interface General {
  timeZone: Setting;
  /** Empty for none. */
  country: Setting;
  /** The names with a comma between them, or empty for every website. */
  formWebsites: Setting;
  allowedHosts: Setting;
  unsubscribeLine: Setting;
  /** `true` or `false`. */
  showDot: Setting;
  /** The codes of the countries with phone numbers. */
  countries: string[];
}

export const useGeneral = () => useApi<General>('/general');

export const namesIn = (text: string) =>
  text
    .split(/[\n,]/)
    .map((name) => name.trim())
    .filter(Boolean);

function useDraft(key: Exclude<keyof General, 'countries'>, data: General) {
  const { value: saved, version } = data[key];
  const [value, setValue] = useState(saved);
  const { busy, run, problem, clear } = useTask();
  return {
    ...{ value, busy, problem },
    isSame: value === saved,
    change(next: string) {
      clear();
      setValue(next);
    },
    save: (json = value) =>
      run(() => api('/general', { method: 'PUT', json: { [key]: { value: json, version } } })),
  };
}

export function useTimeZoneDraft(data: General): SettingDraft {
  const { value, change, save, ...draft } = useDraft('timeZone', data);
  return {
    ...draft,
    save: () => save(),
    fields: <TimeZoneField saved={data.timeZone.value} value={value} onChange={change} />,
  };
}

export function useCountryDraft(data: General): SettingDraft {
  const { value, change, save, ...draft } = useDraft('country', data);
  return {
    ...draft,
    save: () => save(),
    fields: <CountryField countries={data.countries} value={value} onChange={change} />,
  };
}

export function useDotDraft(data: General): SettingDraft {
  const text = useWords(words);
  const { value, change, save, ...draft } = useDraft('showDot', data);
  return {
    ...draft,
    save: () => save(),
    fields: (
      <Switch
        label={text.showDot}
        hint={text.showDotEveryoneHint}
        on={value === 'true'}
        onChange={(on) => change(String(on))}
      />
    ),
  };
}

/** A setting with several names, one in each row. */
function useRowsDraft(
  key: 'formWebsites' | 'allowedHosts',
  data: General,
  read: (row: string) => unknown,
) {
  const saved = namesIn(data[key].value);
  const [rows, setRows] = useState(saved);
  const [wrong, setWrong] = useState<number[]>([]);
  const { busy, problem, change, save } = useDraft(key, data);
  const filled = rows
    .map((row) => row.trim())
    .filter(Boolean)
    .join();
  return {
    ...{ rows, wrong, busy, problem },
    isSame: filled === saved.join(),
    onChange(next: string[]) {
      setWrong([]);
      change('');
      setRows(next);
    },
    async save() {
      const wrong = rows.flatMap((row, index) => (row.trim() && !read(row) ? index : []));
      setWrong(wrong);
      return wrong.length ? false : save(filled);
    },
  };
}

export const errorsFor = (places: number[], error: string) =>
  Object.fromEntries(places.map((index) => [index, error]));

export function useFormWebsitesDraft(data: General): SettingDraft {
  const text = useWords(words);
  const { rows, wrong, onChange, ...draft } = useRowsDraft('formWebsites', data, readWebsite);
  return {
    ...draft,
    fields: (
      <RowsField
        label={text.formWebsites}
        hint={text.formWebsitesHint}
        rowLabel={text.website}
        addLabel={text.addWebsite}
        most={mostWebsites}
        rows={rows}
        rowErrors={errorsFor(wrong, text.notWebsite)}
        onChange={onChange}
      />
    ),
  };
}

export function useAllowedHostsDraft(data: General): SettingDraft {
  const text = useWords(words);
  const { rows, wrong, onChange, ...draft } = useRowsDraft('allowedHosts', data, readHost);
  return {
    ...draft,
    fields: (
      <RowsField
        label={text.allowedHosts}
        hint={text.allowedHostsHint}
        rowLabel={text.host}
        addLabel={text.addHost}
        most={mostHosts}
        rows={rows}
        rowErrors={errorsFor(wrong, text.notHost)}
        onChange={onChange}
      />
    ),
  };
}

const linkField = (label: string) => [{ id: unsubscribeLink, label }];

export function useLineDraft(data: General): SettingDraft {
  const text = useWords(words);
  const [isWrong, setIsWrong] = useState(false);
  const { value, change, save, ...draft } = useDraft('unsubscribeLine', data);
  return {
    ...draft,
    isSame: value.trim() === data.unsubscribeLine.value,
    async save() {
      const isRight = LineText.safeParse(value).success;
      setIsWrong(!isRight);
      return isRight && save(value.trim());
    },
    fields: (
      <MergeTextField
        multiline
        name="unsubscribeLine"
        label={text.unsubscribeLine}
        hint={text.unsubscribeLineHint(tagOf(unsubscribeLink, text.unsubscribeExample))}
        error={
          isWrong
            ? text.badUnsubscribeLine(tagOf(unsubscribeLink, text.unsubscribeExample))
            : undefined
        }
        fields={linkField(text.unsubscribeLink)}
        value={partsOf(value)}
        onChange={(parts) => {
          setIsWrong(false);
          change(textOf(parts));
        }}
      />
    ),
  };
}

/** The saved line for `MergeTextField`, which shows the tag in it. */
function partsOf(value: string): TextPart[] {
  const line = splitLine(value);
  return line
    ? [
        { type: 'text', text: line.before },
        { type: 'field', field: unsubscribeLink, fallback: line.words },
        { type: 'text', text: line.after },
      ]
    : [{ type: 'text', text: value }];
}
const textOf = (parts: TextPart[]) =>
  parts
    .map((part) => (part.type === 'text' ? part.text : tagOf(part.field, part.fallback)))
    .join('');

interface RowProps {
  data: General;
  reload: () => void;
}

function Row({
  setting,
  env,
  mayEdit = true,
  ...row
}: RowProps & {
  name: string;
  note?: string;
  value: ReactNode;
  setting: Setting;
  env: string;
  mayEdit?: boolean;
  useDraft: (data: General) => SettingDraft;
}) {
  const { may } = useUser();
  return (
    <DraftRow
      {...row}
      env={setting.inEnv ? env : undefined}
      mayEdit={mayEdit && may('general.edit')}
    />
  );
}

export function TimeZoneRow(props: RowProps) {
  const text = useWords(words);
  const { timeZone } = props.data;
  return (
    <Row
      {...props}
      name={text.timeZone}
      note={text.timeZoneNote}
      value={zoneName(timeZone.value)}
      setting={timeZone}
      env="TIME_ZONE"
      useDraft={useTimeZoneDraft}
    />
  );
}

export function CountryRow(props: RowProps) {
  const text = useWords(words);
  const countryName = useCountryName();
  const { country } = props.data;
  return (
    <Row
      {...props}
      name={text.defaultCountry}
      note={text.defaultCountryNote}
      value={countryName(country.value)}
      setting={country}
      env="DEFAULT_COUNTRY"
      useDraft={useCountryDraft}
    />
  );
}

export function DotRow(props: RowProps) {
  const text = useWords(words);
  const { showDot } = props.data;
  return (
    <Row
      {...props}
      name={text.dot}
      note={text.dotNote}
      value={showDot.value === 'true' ? text.dotOn : text.dotOff}
      setting={showDot}
      env="SHOW_DOT"
      useDraft={useDotDraft}
    />
  );
}

export function FormWebsitesRow(props: RowProps) {
  const text = useWords(words);
  const { formWebsites } = props.data;
  return (
    <Row
      {...props}
      name={text.formWebsites}
      value={<Names names={namesIn(formWebsites.value)} none={text.everyWebsite} />}
      setting={formWebsites}
      env="FORM_WEBSITES"
      useDraft={useFormWebsitesDraft}
    />
  );
}

export function AllowedHostsRow(props: RowProps) {
  const text = useWords(words);
  const { admin } = useUser();
  const { allowedHosts } = props.data;
  return (
    <Row
      {...props}
      name={text.allowedHosts}
      note={text.allowedHostsNote}
      value={<Names names={namesIn(allowedHosts.value)} none={text.noHosts} />}
      setting={allowedHosts}
      env="ALLOWED_HOSTS"
      mayEdit={admin}
      useDraft={useAllowedHostsDraft}
    />
  );
}

export function Names({ names, none }: { names: string[]; none: string }) {
  return names.length ? <bdi dir="ltr">{names.join(', ')}</bdi> : none;
}

export function LineRow(props: RowProps) {
  const text = useWords(words);
  const { unsubscribeLine } = props.data;
  const line = splitLine(unsubscribeLine.value);
  return (
    <Row
      {...props}
      name={text.unsubscribeLine}
      note={text.unsubscribeLineNote}
      value={
        line && (
          <bdi>
            {line.before}
            <span className="underline">{line.words}</span>
            {line.after}
          </bdi>
        )
      }
      setting={unsubscribeLine}
      env="UNSUBSCRIBE_LINE"
      useDraft={useLineDraft}
    />
  );
}
