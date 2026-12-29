import { GlobeIcon } from '@phosphor-icons/react';
import { useState, type FormEvent } from 'react';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Bars,
  Button,
  Code,
  Content,
  Details,
  Field,
  Form,
  IconTile,
  List,
  ListItem,
  Notice,
  Radios,
  RowsField,
  Section,
  Segmented,
  Stack,
  Status,
  Switch,
  toast,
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
import type { TrackingData, WebsiteViews } from '../../../server/src/tracking-routes.ts';
import { pageWords } from '../pages/words.ts';
import { useTask } from '../use-task.ts';
import { useWhen } from '../when.ts';
import { words } from '../words.ts';
import { SettingsPage } from './settings-pages.tsx';
import { SignedIn } from './tracking-key.tsx';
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
const keys = Object.keys(envNames) as Key[];
const numbers = ['perAddress', 'perVisitor', 'visitDays', 'visitorDays'] as const;
type NumberKey = (typeof numbers)[number];

const periods = ['7', '30', '90'] as const;

/** The code for a website. What a page asks before the script is there waits in `vo.q`. */
const codeFor = (script: string) =>
  `<script>window.vo = window.vo || function () { (vo.q = vo.q || []).push(arguments) }</script>
<script async src="${script}"></script>`;

const listIn = (text: string) =>
  text
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
const filled = (rows: string[]) => listIn(rows.join());

/** Which rows are wrong, with what to say about it. */
const errorsIn = (rows: string[], isRight: (row: string) => boolean, error: string) =>
  Object.fromEntries(
    rows.flatMap((row, index) => (row.trim() && !isRight(row) ? [[index, error]] : [])),
  );
const isRange = (row: string) => {
  const host = readHost(row);
  return Boolean(host && !host.port && ['ip', 'subnet'].includes(host.kind));
};

export function TrackingPage() {
  const text = useWords(trackingWords);
  const tracking = useApi<TrackingData>('/tracking');
  return (
    <SettingsPage of="websites" intro={text.intro}>
      <Content {...tracking} kind="form">
        {(data) => (
          <Stack gap="large">
            <div className="grid gap-x-16 gap-y-10 lg:grid-cols-2">
              <Stack gap="large">
                <Section title={text.code} intro={text.codeIntro}>
                  {data.on.value === 'off' && <Notice>{text.codeOff}</Notice>}
                  <Code stacked label={text.copyCode}>
                    {codeFor(data.script)}
                  </Code>
                  <p className="text-small text-text-muted">{text.sameDomain}</p>
                </Section>
                <Seen seen={data.seen} />
                <SignedIn data={data} reload={tracking.reload} />
              </Stack>
              <Settings data={data} reload={tracking.reload} />
            </div>
            <Views />
          </Stack>
        )}
      </Content>
    </SettingsPage>
  );
}

function Seen({ seen }: { seen: TrackingData['seen'] }) {
  const text = useWords(trackingWords);
  const { moment } = useWhen();
  return (
    <Section title={text.seen}>
      {seen.length ? (
        <List>
          {seen.map(({ website, lastViewAt, working }) => (
            <ListItem
              key={website}
              before={<IconTile icon={GlobeIcon} />}
              title={website}
              after={
                <span className="flex flex-wrap items-center justify-end gap-x-3">
                  {moment(lastViewAt, true)}
                  {working && <Status tone="good">{text.working}</Status>}
                </span>
              }
            />
          ))}
        </List>
      ) : (
        <p className="text-text-muted">{text.seenNone}</p>
      )}
    </Section>
  );
}

function Settings({ data, reload }: { data: TrackingData; reload: () => void }) {
  const text = useWords(trackingWords);
  const common = useWords(words);
  const { number } = useLanguage();
  const mayEdit = useUser().may('general.edit');
  const shown = keys.filter((key) => data[key]);
  const isFixed = (key: Key) => !mayEdit || Boolean(data[key]?.inEnv);
  const list = (value = '') => <bdi>{listIn(value).join(', ')}</bdi>;
  const values = {
    on: { name: text.on, value: data.on.value === 'on' ? common.isOn : common.isOff },
    websites: {
      name: text.websites,
      value: data.websites.value ? list(data.websites.value) : text.noWebsites,
    },
    ownViews: {
      name: text.notAutomatic,
      value: data.ownViews.value ? list(data.ownViews.value) : text.noWebsites,
    },
    mode: { name: text.mode, value: text.modes[data.mode.value] },
    ignored: {
      name: text.ignored,
      value: data.ignored?.value ? list(data.ignored.value) : text.noIgnored,
    },
    ...(Object.fromEntries(
      numbers.map((key) => [key, { name: text[key], value: number(Number(data[key].value)) }]),
    ) as Record<NumberKey, { name: string; value: string }>),
    ...(Object.fromEntries(
      noticed.map((key) => [
        key,
        { name: text[key], value: data[key].value === 'on' ? common.isOn : common.isOff },
      ]),
    ) as Record<Noticed, { name: string; value: string }>),
  };
  const fixed = shown.filter(isFixed);
  return (
    <Section title={text.settings}>
      {shown
        .filter((key) => data[key]?.inEnv)
        .map((key) => (
          <Notice key={key}>{common.fromEnv(envNames[key])}</Notice>
        ))}
      {fixed.length > 0 && <Details items={fixed.map((key) => values[key])} />}
      {fixed.length < shown.length && (
        <SettingsForm
          key={shown.map((key) => data[key]?.version).join(' ')}
          data={data}
          reload={reload}
        />
      )}
    </Section>
  );
}

/** Only what is not in .env. */
function SettingsForm({ data, reload }: { data: TrackingData; reload: () => void }) {
  const text = useWords(trackingWords);
  const common = useWords(words);
  const { number } = useLanguage();
  const [on, setOn] = useState(data.on.value);
  const [websites, setWebsites] = useState(() => listIn(data.websites.value));
  const [ownViews, setOwnViews] = useState(() => listIn(data.ownViews.value));
  const [mode, setMode] = useState(data.mode.value);
  const [ignored, setIgnored] = useState(() => listIn(data.ignored?.value ?? ''));
  const [counts, setCounts] = useState(
    () =>
      Object.fromEntries(numbers.map((key) => [key, data[key].value])) as Record<NumberKey, string>,
  );
  const [notices, setNotices] = useState(
    () =>
      Object.fromEntries(noticed.map((key) => [key, data[key].value])) as Record<Noticed, string>,
  );
  const [errors, setErrors] = useState<{
    websites?: Record<number, string>;
    ignored?: Record<number, string>;
    numbers?: Partial<Record<NumberKey, string>>;
  }>({});
  const { busy, run, problem, clear } = useTask();

  const names = [...new Set(websites.flatMap((row) => readWebsite(row) ?? []))];
  const now: Record<Key, string> = {
    on,
    websites: filled(websites).join(', '),
    // A website that is not in the list any more needs no choice either.
    ownViews: ownViews.filter((name) => data.websites.inEnv || names.includes(name)).join(', '),
    mode,
    ignored: filled(ignored).join(', '),
    ...(Object.fromEntries(numbers.map((key) => [key, counts[key].trim()])) as Record<
      NumberKey,
      string
    >),
    ...notices,
  };
  const changed = keys.filter(
    (key) => data[key] && !data[key].inEnv && now[key] !== data[key].value,
  );

  const change =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      clear();
      setErrors({});
      set(value);
    };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    const isRight = (key: NumberKey) =>
      /^\d{1,7}$/.test(now[key]) &&
      Number(now[key]) >= limits[key].least &&
      Number(now[key]) <= limits[key].most;
    const wrong = {
      websites: errorsIn(websites, (row) => Boolean(readWebsite(row)), common.notWebsite),
      ignored: errorsIn(ignored, isRange, common.errors['bad-address'] ?? ''),
      numbers: Object.fromEntries(
        numbers.flatMap((key) => {
          const { least, most } = limits[key];
          return isRight(key) ? [] : [[key, text.badNumber(number(least), number(most))]];
        }),
      ),
    };
    setErrors(wrong);
    if (Object.values(wrong).some((all) => Object.keys(all).length)) {
      return;
    }
    const json = Object.fromEntries(
      changed.map((key) => [key, { value: now[key], version: data[key]?.version }]),
    );
    if (await run(() => api('/tracking', { method: 'PUT', json }))) {
      toast({ title: common.saved });
      reload();
    }
  };

  return (
    <Form onSubmit={save}>
      {problem && <Notice tone="bad" title={problem} />}
      {!data.on.inEnv && (
        <Switch
          label={text.on}
          hint={text.onHint}
          on={on === 'on'}
          onChange={(is) => change(setOn)(is ? 'on' : 'off')}
        />
      )}
      {!data.websites.inEnv && (
        <RowsField
          label={text.websites}
          hint={text.websitesHint}
          rowLabel={common.website}
          addLabel={common.addWebsite}
          most={mostWebsites}
          rows={websites}
          rowErrors={errors.websites}
          onChange={change(setWebsites)}
        />
      )}
      {!data.ownViews.inEnv && names.length > 0 && (
        <fieldset className="w-full min-w-0">
          <legend className="text-[13.5px] leading-[18px] font-semibold">{text.automatic}</legend>
          <p className="text-small text-text-muted">{text.automaticHint}</p>
          {names.map((name) => (
            <Switch
              key={name}
              label={name}
              on={!ownViews.includes(name)}
              onChange={(is) =>
                change(setOwnViews)(
                  is ? ownViews.filter((other) => other !== name) : [...ownViews, name],
                )
              }
            />
          ))}
        </fieldset>
      )}
      {!data.mode.inEnv && (
        <Radios
          label={text.mode}
          value={mode}
          options={trackingModes.map((value) => ({
            value,
            label: text.modes[value],
            detail: text.modeHints[value],
          }))}
          onChange={change(setMode)}
        />
      )}
      {mode === 'follow' && (
        <Notice stacked tone="wait" title={text.followWarning}>
          {text.followWarningText}
        </Notice>
      )}
      {data.ignored && !data.ignored.inEnv && (
        <RowsField
          label={text.ignored}
          hint={text.ignoredHint}
          rowLabel={text.ignoredRow}
          addLabel={text.addIgnored}
          most={limits.ranges}
          rows={ignored}
          rowErrors={errors.ignored}
          onChange={change(setIgnored)}
        />
      )}
      {noticed.some((key) => !data[key].inEnv) && (
        <fieldset className="w-full min-w-0">
          <legend className="text-[13.5px] leading-[18px] font-semibold">{text.events}</legend>
          <p className="text-small text-text-muted">{text.eventsHint}</p>
          {noticed
            // Without searches, there is nothing to say about what people search for.
            .filter(
              (key) => !data[key].inEnv && (key !== 'searchWords' || notices.searches === 'on'),
            )
            .map((key) => (
              <Switch
                key={key}
                label={text[key]}
                hint={key === 'searchWords' ? text.searchWordsHint : undefined}
                on={notices[key] === 'on'}
                onChange={(is) => change(setNotices)({ ...notices, [key]: is ? 'on' : 'off' })}
              />
            ))}
        </fieldset>
      )}
      {numbers
        .filter((key) => !data[key].inEnv)
        .map((key) => (
          <Field
            key={key}
            name={key}
            label={text[key]}
            hint={key === 'visitDays' ? undefined : text[`${key}Hint`]}
            error={errors.numbers?.[key]}
            inputMode="numeric"
            autoComplete="off"
            dir="ltr"
            maxLength={7}
            value={counts[key]}
            onChange={({ target }) => change(setCounts)({ ...counts, [key]: target.value })}
          />
        ))}
      <div>
        <Button busy={busy} disabled={!changed.length}>
          {common.save}
        </Button>
      </div>
    </Form>
  );
}

/** How often visitors opened the pages of all websites together, and which ones the most. */
function Views() {
  const text = useWords(trackingWords);
  const common = useWords(pageWords);
  const { number, date } = useLanguage();
  const [period, setPeriod] = useState<(typeof periods)[number]>('30');
  const views = useApi<WebsiteViews>(`/tracking/views?days=${period}`);
  // At noon, so no time zone makes it the day before.
  const dayOf = (name: string) =>
    date(new Date(`${name}T12:00:00`), { day: 'numeric', month: 'long' });
  return (
    <Section
      title={text.views}
      intro={text.viewsIntro}
      actions={
        <Segmented
          label={common.period}
          value={period}
          onChange={setPeriod}
          options={periods.map((days) => ({ value: days, label: common.lastDays(number(+days)) }))}
        />
      }
    >
      <Content {...views}>
        {({ days, pages }) => {
          const total = number(days.reduce((sum, { views }) => sum + views, 0));
          if (!pages.length) {
            return <p className="text-text-muted">{text.noViews}</p>;
          }
          return (
            <Stack gap="large">
              <Bars
                label={common.viewsChart(total, number(days.length))}
                bars={days.map((one) => ({ label: dayOf(one.day), value: one.views }))}
              />
              <section aria-labelledby="most-viewed">
                <h3 id="most-viewed" className="font-semibold">
                  {text.pages}
                </h3>
                <List>
                  {pages.map(({ id, website, address, title, views }) => (
                    <ListItem
                      key={id}
                      title={<span className="wrap-anywhere">{title || website + address}</span>}
                      detail={title && <span className="wrap-anywhere">{website + address}</span>}
                      after={text.count(views, number(views))}
                    />
                  ))}
                </List>
              </section>
            </Stack>
          );
        }}
      </Content>
    </Section>
  );
}
