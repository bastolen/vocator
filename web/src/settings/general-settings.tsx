import { useState, type ReactNode } from 'react';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  ChoiceField,
  RowsField,
  SettingRow,
  TextArea,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { mostWebsites, readWebsite } from '../../../server/src/form-place.ts';
import { mostHosts, readHost } from '../../../server/src/host-names.ts';
import { LineText } from '../../../server/src/unsubscribe-text.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { SettingDialog, type SettingDraft } from './setting-dialog.tsx';

interface Setting {
  value: string;
  version: number;
  /** Whether it comes from .env. */
  inEnv: boolean;
}

/** The settings at `/general`. Each of them is on the page where it belongs. */
export interface General {
  timeZone: Setting;
  /** Empty for none. */
  country: Setting;
  /** The names with a comma between them, or empty for every website. */
  formWebsites: Setting;
  allowedHosts: Setting;
  unsubscribeEn: Setting;
  unsubscribeNl: Setting;
  /** The codes of the countries with phone numbers. */
  countries: string[];
}

export const useGeneral = () => useApi<General>('/general');

const namesIn = (text: string) =>
  text
    .split(/[\n,]/)
    .map((name) => name.trim())
    .filter(Boolean);

const zoneName = (timeZone: string) => timeZone.replaceAll('_', ' ');

/** The name of a country in the language of whoever looks. */
function useCountryName() {
  const text = useWords(words);
  const { locale } = useLanguage();
  const names = new Intl.DisplayNames(locale, { type: 'region' });
  return (code: string) => (code ? (names.of(code) ?? code) : text.noCountry);
}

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
  const text = useWords(words);
  const { value, change, save, ...draft } = useDraft('timeZone', data);
  // The list of a browser has no UTC. Another name for a zone can be saved too.
  const zones = new Set(['UTC', data.timeZone.value, ...Intl.supportedValuesOf('timeZone')]);
  return {
    ...draft,
    save: () => save(),
    fields: (
      <ChoiceField
        label={text.timeZone}
        hint={text.timeZoneHint}
        value={value}
        options={[...zones].map((zone) => ({ value: zone, label: zoneName(zone) }))}
        onChange={change}
      />
    ),
  };
}

export function useCountryDraft(data: General): SettingDraft {
  const text = useWords(words);
  const { locale } = useLanguage();
  const countryName = useCountryName();
  const { value, change, save, ...draft } = useDraft('country', data);
  const countries = data.countries
    .map((code) => ({ value: code, label: countryName(code) }))
    .toSorted((one, other) => one.label.localeCompare(other.label, locale));
  return {
    ...draft,
    save: () => save(),
    fields: (
      <ChoiceField
        label={text.defaultCountry}
        hint={text.defaultCountryHint}
        value={value}
        options={[{ value: '', label: text.noCountry }, ...countries]}
        onChange={change}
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

const errorsFor = (places: number[], error: string) =>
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

const lines = {
  en: { key: 'unsubscribeEn', env: 'UNSUBSCRIBE_LINE_EN' },
  nl: { key: 'unsubscribeNl', env: 'UNSUBSCRIBE_LINE_NL' },
} as const;

export function useLineDraft(data: General, language: 'en' | 'nl'): SettingDraft {
  const text = useWords(words);
  const [isWrong, setIsWrong] = useState(false);
  const { value, change, save, ...draft } = useDraft(lines[language].key, data);
  return {
    ...draft,
    isSame: value.trim() === data[lines[language].key].value,
    async save() {
      const isRight = LineText.safeParse(value).success;
      setIsWrong(!isRight);
      return isRight && save();
    },
    fields: (
      <TextArea
        rows={3}
        lang={language}
        name={lines[language].key}
        autoComplete="off"
        maxLength={500}
        label={text.unsubscribeLine[language]}
        hint={text.unsubscribeLineHint}
        error={isWrong ? text.badUnsubscribeLine : undefined}
        value={value}
        onChange={({ target }) => {
          setIsWrong(false);
          change(target.value);
        }}
      />
    ),
  };
}

interface RowProps {
  data: General;
  reload: () => void;
}

/** A row with a dialog of its own. The dialog is only there while it is open. */
function Row({
  name,
  note,
  value,
  setting,
  env,
  mayEdit = true,
  data,
  reload,
  useSetting,
}: RowProps & {
  name: string;
  note?: string;
  value: ReactNode;
  setting: Setting;
  env: string;
  mayEdit?: boolean;
  useSetting: (data: General) => SettingDraft;
}) {
  const { may } = useUser();
  const [open, setOpen] = useState(false);
  return (
    <>
      <SettingRow
        {...{ name, note, value }}
        env={setting.inEnv ? env : undefined}
        onEdit={mayEdit && may('general.edit') ? () => setOpen(true) : undefined}
      />
      {open && (
        <DraftDialog
          {...{ name, data, useSetting }}
          onClose={() => setOpen(false)}
          onSaved={reload}
        />
      )}
    </>
  );
}

function DraftDialog({
  name,
  data,
  useSetting,
  onClose,
  onSaved,
}: {
  name: string;
  data: General;
  useSetting: (data: General) => SettingDraft;
  onClose: () => void;
  onSaved: () => void;
}) {
  return <SettingDialog title={name} draft={useSetting(data)} {...{ onClose, onSaved }} />;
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
      useSetting={useTimeZoneDraft}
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
      useSetting={useCountryDraft}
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
      useSetting={useFormWebsitesDraft}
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
      useSetting={useAllowedHostsDraft}
    />
  );
}

function Names({ names, none }: { names: string[]; none: string }) {
  return names.length ? <bdi dir="ltr">{names.join(', ')}</bdi> : none;
}

export function LineRow({ language, ...props }: RowProps & { language: 'en' | 'nl' }) {
  const text = useWords(words);
  const setting = props.data[lines[language].key];
  return (
    <Row
      {...props}
      name={text.unsubscribeLine[language]}
      value={
        <span lang={language} dir="ltr">
          {setting.value}
        </span>
      }
      setting={setting}
      env={lines[language].env}
      useSetting={language === 'en' ? useEnglishLine : useDutchLine}
    />
  );
}
const useEnglishLine = (data: General) => useLineDraft(data, 'en');
const useDutchLine = (data: General) => useLineDraft(data, 'nl');
