import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';

import { api, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Checkbox,
  ChoiceField,
  FormErrors,
  Notice,
  Radios,
  Row,
  Section,
  SelectField,
  Stack,
  TagField,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { dateOrders, readCell } from '../../../server/src/import-values.ts';
import type { ImportSettings } from '../../../server/src/imports.ts';
import type { AboutContacts } from '../contacts/use-contacts.ts';
import { FieldForm } from '../fields/field-form.tsx';
import {
  fillGroups,
  standardFields,
  useGroupTitle,
  useStandardTitle,
  type StandardName,
} from '../fields/groups.ts';
import { dutch } from '../fields/use-fields.ts';
import { MakeSegment } from '../segments/new-segment.tsx';
import { segmentWords } from '../segments/words.ts';
import { sure } from '../sure.ts';
import { useNewest } from '../use-newest.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { guessDates, looksLikeTitles, matchColumns } from './match.ts';
import { SegmentChoice } from './segment-choice.tsx';
import { useMainFields, useStopFields, type OneImport } from './use-imports.ts';
import { importWords } from './words.ts';

const newField = 'new';
const dateExamples = { year: '2026-12-31', day: '31-12-2026', month: '12/31/2026' };

/** Where each column goes, and what to do with the people in the file. */
export function MatchColumns({
  one,
  about,
  reloadFields,
  onChecked,
}: {
  one: OneImport;
  about: AboutContacts;
  reloadFields: () => void;
  onChecked: () => void;
}) {
  const text = useWords(importWords);
  const own = useWords(words);
  const segment = useWords(segmentWords);
  const { number, locale } = useLanguage();
  const { may } = useUser();
  const navigate = useNavigate();
  const main = useMainFields();
  const stops = useStopFields();
  const groupTitle = useGroupTitle();
  const standardTitle = useStandardTitle();
  const { sample, settings } = one;
  const fields = about.fields.filter(({ sensitive }) => !sensitive || about.maySeeSensitive);
  const targets = [
    { value: 'vocatorId', title: text.vocatorId },
    ...main,
    ...stops,
    ...fields.map(({ name, title }) => ({ value: `field:${name}`, title, also: dutch[name] })),
  ];
  const [titles, setTitles] = useState(settings?.titles ?? looksLikeTitles(sample[0]));
  const [columns, setColumns] = useState<(string | null)[]>(() => {
    if (settings) {
      return settings.columns;
    }
    const first = titles ? sure(sample[0]) : [];
    return matchColumns(
      Array.from({ length: one.columns }, (_, index) => first[index] ?? ''),
      targets,
    );
  });
  const [chosenDates, setDates] = useState(settings?.dates);
  const [mode, setMode] = useState<ImportSettings['mode']>(settings?.mode ?? 'both');
  const [tags, setTags] = useState(settings?.tags ?? []);
  const [segmentId, setSegmentId] = useState(settings?.segmentId ?? null);
  const [making, setMaking] = useState(false);
  /** The column that gets a new field, and the name of that field once it is saved. */
  const [adding, setAdding] = useState<{ index: number; name?: string }>();
  const [wrong, setWrong] = useState('');
  const { busy, run, problem } = useTask();

  const rows = titles ? sample.slice(1) : sample;
  const dateColumns = columns.flatMap((name, index) =>
    name === 'unsubscribed' ||
    name === 'blocked' ||
    fields.some((field) => field.type === 'date' && `field:${field.name}` === name)
      ? [index]
      : [],
  );
  const dates = chosenDates ?? guessDates(rows, dateColumns);
  const titleOf = (index: number) =>
    (titles && sure(sample[0])[index]?.trim()) || text.column(number(index + 1));
  // Each field takes one column, so the one that had it before gets nothing.
  const choose = (index: number, value: string | null) =>
    setColumns((before) =>
      before.map((name, place) =>
        place === index ? value : value !== null && name === value ? null : name,
      ),
    );

  const isLoaded = adding?.name && about.fields.some(({ name }) => name === adding.name);
  const now = useNewest({ adding, choose });
  useEffect(() => {
    const { adding, choose } = now.current;
    if (!isLoaded || !adding) {
      return;
    }
    choose(adding.index, `field:${adding.name}`);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- The new field first has to be loaded.
    setAdding(undefined);
  }, [isLoaded, now]);

  const options = useMemo(
    () => [
      { value: '', label: text.leaveOut },
      { value: 'vocatorId', label: text.vocatorId },
      ...(may('fields.edit') ? [{ value: newField, label: text.newField }] : []),
      // As they are on the page of a contact.
      ...fillGroups(about.groups, fields).flatMap((group) =>
        group.fields.map(({ name, custom }) => ({
          value: custom ? `field:${name}` : standardFields[name as StandardName].key,
          label: custom?.title ?? standardTitle(name as StandardName),
          group: groupTitle(group),
        })),
      ),
      ...stops.map(({ value, title }) => ({ value, label: title, group: own.emails })),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- The others follow from these two.
    [about, text],
  );

  async function check(background = false) {
    const isKnown = ['email', 'externalId', ...(mode === 'both' ? ['vocatorId'] : [])].some(
      (name) => columns.includes(name),
    );
    const mistake =
      mode !== 'update' && !isKnown
        ? text.noPerson
        : columns.every((name) => name === null)
          ? text.noColumns
          : '';
    setWrong(mistake);
    if (mistake) {
      return;
    }
    const json: ImportSettings & { background: boolean } = {
      ...{ titles, columns, dates, mode, tags, background },
      // Someone else can have chosen one.
      ...{ segmentId: may('segments.edit') ? segmentId : null },
    };
    if (await run(() => api(`/imports/${one.id}/check`, { json }))) {
      onChecked();
    }
  }

  const mistake = wrong || problem;
  const listed = new Intl.ListFormat(locale, { type: 'unit' });
  return (
    <>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void check();
        }}
      >
        <Stack gap="large">
          {one.problem && <Notice tone="wait" title={own.errors[one.problem] ?? one.problem} />}
          {mistake && <FormErrors key={mistake} errors={[{ field: 'columns', text: mistake }]} />}
          <Section title={text.match}>
            <Stack>
              <p className="text-text-muted">{text.matchIntro}</p>
              <Checkbox
                label={text.hasTitles}
                checked={titles}
                onChange={({ target }) => setTitles(target.checked)}
              />
              <ul className="flex flex-col divide-y divide-line border-y border-line">
                {columns.map((value, index) => {
                  const examples = [
                    ...new Set(rows.map((row) => readCell(row[index])).filter(Boolean)),
                  ];
                  return (
                    <li
                      // eslint-disable-next-line react/no-array-index-key -- Its place is what makes it this one.
                      key={index}
                      className="grid items-center gap-x-6 gap-y-2 py-3 sm:grid-cols-2"
                    >
                      <div className="min-w-0">
                        <b className="block font-semibold wrap-anywhere">
                          <bdi>{titleOf(index)}</bdi>
                        </b>
                        <span className="line-clamp-2 text-small wrap-anywhere text-text-muted">
                          {examples.length
                            ? listed.format(examples.slice(0, 3).map((one) => `\u2068${one}\u2069`))
                            : text.noExample}
                        </span>
                      </div>
                      <ChoiceField
                        hideLabel
                        label={text.goesTo(`\u2068${titleOf(index)}\u2069`)}
                        name={index ? undefined : 'columns'}
                        options={options}
                        value={value ?? ''}
                        onChange={(chosen) =>
                          chosen === newField ? setAdding({ index }) : choose(index, chosen || null)
                        }
                      />
                    </li>
                  );
                })}
              </ul>
              {columns.some((name) => stops.some(({ value }) => value === name)) && (
                <p className="text-small text-text-muted">{text.stopsHint}</p>
              )}
              {columns.includes('vocatorId') && (
                <p className="text-small text-text-muted">{text.vocatorIdHint}</p>
              )}
              {dateColumns.length > 0 && (
                <SelectField
                  label={text.dates}
                  hint={text.datesHint}
                  value={dates}
                  onChange={(order) => setDates(order as typeof dates)}
                  options={dateOrders.map((value) => ({ value, label: dateExamples[value] }))}
                />
              )}
            </Stack>
          </Section>
          <Section title={text.options}>
            <Stack>
              <Radios
                label={text.mode}
                value={mode}
                onChange={setMode}
                options={(['both', 'add', 'update'] as const).map((value) => ({
                  ...{ value, label: text.modes[value], detail: text.modeDetails[value] },
                }))}
              />
              <p className="text-small text-text-muted">{text.modeHint}</p>
              <TagField
                label={text.tags}
                hint={text.tagsHint}
                values={tags}
                suggestions={about.tags}
                onChange={setTags}
              />
              {may('segments.edit') && (
                <SegmentChoice
                  value={segmentId}
                  onChange={setSegmentId}
                  onNew={() => setMaking(true)}
                />
              )}
            </Stack>
          </Section>
          {one.isLarge && <p className="text-text-muted">{text.backgroundHint}</p>}
          <Row className="justify-end">
            <Button
              type="button"
              kind="quiet"
              onClick={async () => {
                const work = () => api(`/imports/${one.id}`, { method: 'DELETE' });
                if (await run(work)) {
                  void navigate('/contacts/import');
                }
              }}
            >
              {one.result ? text.leaveRest : text.forget}
            </Button>
            {one.isLarge && (
              <Button type="button" kind="second" busy={busy} onClick={() => check(true)}>
                {text.background}
              </Button>
            )}
            <Button busy={busy}>{text.check}</Button>
          </Row>
        </Stack>
      </form>
      {making && (
        <MakeSegment
          title={segment.newSegment}
          onClose={() => setMaking(false)}
          onMade={(id) => {
            setSegmentId(id);
            setMaking(false);
          }}
        />
      )}
      {adding && !adding.name && (
        <FieldForm
          title={titles ? sure(sample[0])[adding.index]?.trim() : undefined}
          groups={about.groups}
          onClose={() => setAdding(undefined)}
          onSaved={(name) => {
            setAdding({ ...adding, name });
            reloadFields();
          }}
        />
      )}
    </>
  );
}
