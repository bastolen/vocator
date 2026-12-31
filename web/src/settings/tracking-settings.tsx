import { useState, type ReactNode } from 'react';

import { api, useUser } from '@vocator/plugin-kit/screen';
import {
  Field,
  Notice,
  Radios,
  RowsField,
  SettingRows,
  Switch,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { mostWebsites, readWebsite } from '../../../server/src/form-place.ts';
import { readHost } from '../../../server/src/host-names.ts';
import {
  limits,
  noticed,
  trackingModes,
  type Noticed,
} from '../../../server/src/tracking-place.ts';
import type { TrackingData } from '../../../server/src/tracking-routes.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { DraftRow } from './draft-row.tsx';
import { errorsFor, Names, namesIn } from './general-settings.tsx';
import type { SettingDraft } from './setting-dialog.tsx';
import { trackingWords } from './tracking-words.ts';

const envNames = {
  on: 'TRACKING',
  websites: 'TRACKING_WEBSITES',
  ownViews: 'TRACKING_OWN_VIEWS',
  mode: 'TRACKING_MODE',
  ignored: 'TRACKING_IGNORED_ADDRESSES',
  perAddress: 'TRACKING_PER_ADDRESS',
  perVisitor: 'TRACKING_PER_VISITOR',
  visitDays: 'TRACKING_VISIT_DAYS',
  visitorDays: 'TRACKING_VISITOR_DAYS',
  bottom: 'TRACKING_BOTTOM',
  links: 'TRACKING_LINKS',
  downloads: 'TRACKING_DOWNLOADS',
  searches: 'TRACKING_SEARCHES',
  searchWords: 'TRACKING_SEARCH_WORDS',
} as const;
type Key = keyof typeof envNames;
export const numbers = ['perAddress', 'perVisitor', 'visitDays', 'visitorDays'] as const;
type NumberKey = (typeof numbers)[number];

type UseDraft = (data: TrackingData) => SettingDraft;

const isRange = (row: string) => {
  const host = readHost(row);
  return Boolean(host && !host.port && ['ip', 'subnet'].includes(host.kind));
};
const filled = (rows: string[]) => namesIn(rows.join()).join(', ');

const isOn = (data: TrackingData, key: Noticed) => data[key].value === 'on';

/** Every setting of website tracking, each with a dialog of its own. */
export function TrackingSettings({ data, reload }: { data: TrackingData; reload: () => void }) {
  const text = useWords(trackingWords);
  const common = useWords(words);
  const { number } = useLanguage();
  const mayEdit = useUser().may('general.edit');
  const websites = namesIn(data.websites.value);
  const ownViews = namesIn(data.ownViews.value);
  // Without searches, there is nothing to say about what people search for.
  const noticedNow = noticed.filter(
    (key) => isOn(data, key) && (key !== 'searchWords' || isOn(data, 'searches')),
  );
  const row = (setting: Key, name: string, value: ReactNode, useDraft: UseDraft) => (
    <DraftRow
      key={setting}
      {...{ name, value, mayEdit, useDraft, data, reload }}
      env={data[setting]?.inEnv ? envNames[setting] : undefined}
    />
  );
  return (
    <SettingRows>
      {row('on', text.on, data.on.value === 'on' ? common.isOn : common.isOff, useOnDraft)}
      {row(
        'websites',
        text.websites,
        <Names names={websites} none={text.noWebsites} />,
        useWebsitesDraft,
      )}
      {(websites.length > 0 || ownViews.length > 0) &&
        row(
          'ownViews',
          text.automatic,
          ownViews.length ? text.automaticNot(ownViews.join(', ')) : text.automaticAll,
          useOwnViewsDraft,
        )}
      {row('mode', text.mode, text.modes[data.mode.value], useModeDraft)}
      <DraftRow
        {...{ mayEdit, data, reload }}
        name={text.events}
        value={noticedNow.map((key) => text[key]).join(', ') || text.noEvents}
        env={
          noticed.every((key) => data[key].inEnv)
            ? noticed.map((key) => envNames[key]).join(', ')
            : undefined
        }
        useDraft={useNoticedDraft}
      />
      {data.ignored &&
        row(
          'ignored',
          text.ignored,
          <Names names={namesIn(data.ignored.value)} none={text.noIgnored} />,
          useIgnoredDraft,
        )}
      {numbers.map((key) =>
        row(key, text[key], number(Number(data[key].value)), numberDrafts[key]),
      )}
    </SettingRows>
  );
}

/** Saves what is different from before, so nothing else gets a new version. */
function useSave(data: TrackingData, next: Partial<Record<Key, string>>) {
  const { busy, run, problem, clear } = useTask();
  const json = Object.fromEntries(
    Object.entries(next).flatMap(([key, value]) => {
      const now = data[key as Key];
      return now && now.value !== value ? [[key, { value, version: now.version }]] : [];
    }),
  );
  return {
    ...{ busy, problem, clear },
    isSame: Object.keys(json).length === 0,
    save: () => run(() => api('/tracking', { method: 'PUT', json })),
  };
}

function useOnDraft(data: TrackingData): SettingDraft {
  const text = useWords(trackingWords);
  const [on, setOn] = useState(data.on.value);
  const { clear, ...draft } = useSave(data, { on });
  return {
    ...draft,
    fields: (
      <Switch
        label={text.on}
        hint={text.onHint}
        on={on === 'on'}
        onChange={(is) => {
          clear();
          setOn(is ? 'on' : 'off');
        }}
      />
    ),
  };
}

function useWebsitesDraft(data: TrackingData): SettingDraft {
  const text = useWords(trackingWords);
  const common = useWords(words);
  const [rows, setRows] = useState(() => namesIn(data.websites.value));
  const [wrong, setWrong] = useState<number[]>([]);
  const names = rows.flatMap((row) => readWebsite(row) ?? []);
  const { clear, save, ...draft } = useSave(data, {
    websites: filled(rows),
    // A website that is not in the list any more needs no choice about its views either.
    ...(!data.ownViews.inEnv && {
      ownViews: namesIn(data.ownViews.value)
        .filter((name) => names.includes(name))
        .join(', '),
    }),
  });
  return {
    ...draft,
    async save() {
      const wrong = rows.flatMap((row, index) => (row.trim() && !readWebsite(row) ? index : []));
      setWrong(wrong);
      return !wrong.length && save();
    },
    fields: (
      <RowsField
        label={text.websites}
        hint={text.websitesHint}
        rowLabel={common.website}
        addLabel={common.addWebsite}
        most={mostWebsites}
        rows={rows}
        rowErrors={errorsFor(wrong, common.notWebsite)}
        onChange={(next) => {
          clear();
          setWrong([]);
          setRows(next);
        }}
      />
    ),
  };
}

function useOwnViewsDraft(data: TrackingData): SettingDraft {
  const text = useWords(trackingWords);
  const [ownViews, setOwnViews] = useState(() => namesIn(data.ownViews.value));
  const { clear, ...draft } = useSave(data, { ownViews: ownViews.join(', ') });
  const names = new Set([...namesIn(data.websites.value), ...namesIn(data.ownViews.value)]);
  return {
    ...draft,
    fields: (
      <fieldset className="w-full min-w-0">
        <legend className="text-small text-text-muted">{text.automaticHint}</legend>
        {[...names].map((name) => (
          <Switch
            key={name}
            label={name}
            on={!ownViews.includes(name)}
            onChange={(is) => {
              clear();
              setOwnViews(is ? ownViews.filter((other) => other !== name) : [...ownViews, name]);
            }}
          />
        ))}
      </fieldset>
    ),
  };
}

function useModeDraft(data: TrackingData): SettingDraft {
  const text = useWords(trackingWords);
  const [mode, setMode] = useState(data.mode.value);
  const { clear, ...draft } = useSave(data, { mode });
  return {
    ...draft,
    fields: (
      <>
        <Radios
          label={text.mode}
          value={mode}
          options={trackingModes.map((value) => ({
            value,
            label: text.modes[value],
            detail: text.modeHints[value],
          }))}
          onChange={(next) => {
            clear();
            setMode(next);
          }}
        />
        {mode === 'follow' && (
          <Notice stacked tone="wait" title={text.followWarning}>
            {text.followWarningText}
          </Notice>
        )}
      </>
    ),
  };
}

/** What the script notices besides pages. Each has a setting of its own, also in .env. */
function useNoticedDraft(data: TrackingData): SettingDraft {
  const text = useWords(trackingWords);
  const common = useWords(words);
  const [now, setNow] = useState(
    () =>
      Object.fromEntries(noticed.map((key) => [key, data[key].value])) as Record<Noticed, string>,
  );
  const { clear, ...draft } = useSave(data, now);
  const shown = noticed.filter((key) => key !== 'searchWords' || now.searches === 'on');
  const inEnv = shown.filter((key) => data[key].inEnv);
  return {
    ...draft,
    fields: (
      <>
        <fieldset className="w-full min-w-0">
          <legend className="text-small text-text-muted">{text.eventsHint}</legend>
          {shown
            .filter((key) => !data[key].inEnv)
            .map((key) => (
              <Switch
                key={key}
                label={text[key]}
                hint={key === 'searchWords' ? text.searchWordsHint : undefined}
                on={now[key] === 'on'}
                onChange={(is) => {
                  clear();
                  setNow({ ...now, [key]: is ? 'on' : 'off' });
                }}
              />
            ))}
        </fieldset>
        {inEnv.map((key) => (
          <Notice key={key} title={`${text[key]}: ${isOn(data, key) ? common.isOn : common.isOff}`}>
            {common.fromEnv(envNames[key])}
          </Notice>
        ))}
      </>
    ),
  };
}

function useIgnoredDraft(data: TrackingData): SettingDraft {
  const text = useWords(trackingWords);
  const common = useWords(words);
  const [rows, setRows] = useState(() => namesIn(data.ignored?.value ?? ''));
  const [wrong, setWrong] = useState<number[]>([]);
  const { clear, save, ...draft } = useSave(data, { ignored: filled(rows) });
  return {
    ...draft,
    async save() {
      const wrong = rows.flatMap((row, index) => (row.trim() && !isRange(row) ? index : []));
      setWrong(wrong);
      return !wrong.length && save();
    },
    fields: (
      <RowsField
        label={text.ignored}
        hint={text.ignoredHint}
        rowLabel={text.ignoredRow}
        addLabel={text.addIgnored}
        most={limits.ranges}
        rows={rows}
        rowErrors={errorsFor(wrong, common.errors['bad-address'] ?? '')}
        onChange={(next) => {
          clear();
          setWrong([]);
          setRows(next);
        }}
      />
    ),
  };
}

const numberDraft = (key: NumberKey) =>
  function useNumberDraft(data: TrackingData): SettingDraft {
    const text = useWords(trackingWords);
    const { number } = useLanguage();
    const [value, setValue] = useState(data[key].value);
    const [isWrong, setIsWrong] = useState(false);
    const { clear, save, ...draft } = useSave(data, { [key]: value.trim() });
    const { least, most } = limits[key];
    return {
      ...draft,
      async save() {
        const amount = /^\d{1,7}$/.test(value.trim()) ? Number(value) : 0;
        const isRight = amount >= least && amount <= most;
        setIsWrong(!isRight);
        return isRight && save();
      },
      fields: (
        <Field
          name={key}
          label={text[key]}
          hint={key === 'visitDays' ? undefined : text[`${key}Hint`]}
          error={isWrong ? text.badNumber(number(least), number(most)) : undefined}
          inputMode="numeric"
          autoComplete="off"
          dir="ltr"
          maxLength={7}
          value={value}
          onChange={({ target }) => {
            clear();
            setIsWrong(false);
            setValue(target.value);
          }}
        />
      ),
    };
  };
const numberDrafts = {
  perAddress: numberDraft('perAddress'),
  perVisitor: numberDraft('perVisitor'),
  visitDays: numberDraft('visitDays'),
  visitorDays: numberDraft('visitorDays'),
};
