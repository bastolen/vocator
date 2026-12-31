import { ChartLineUpIcon, PlusIcon, TrashIcon } from '@phosphor-icons/react';
import { useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Card,
  Content,
  Details,
  Dialog,
  Empty,
  Field,
  IconButton,
  List,
  ListItem,
  Notice,
  NumberField,
  Page,
  Section,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { useKeepTyped } from '../form-screen.tsx';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { AlsoChangedBy, Rules, ShownRules } from './rules.tsx';
import { ScoreMenu } from './score-menu.tsx';
import { changedRules, readPoints, toRow, type ScoreRules } from './use-rules.ts';
import { isolate, useShownTitle, type Level, type Score } from './use-scores.ts';
import { scoreWords } from './words.ts';

const back = '/contacts/scores';

/** One score with its levels. */
export function ScorePage() {
  const text = useWords(scoreWords);
  const own = useWords(words);
  const navigate = useNavigate();
  const { id } = useParams();
  const mayEdit = useUser().may('scores.edit');
  const scores = useApi<{ scores: Score[] }>('/scores');
  const score = scores.data?.scores.find((score) => score.id === id);
  const rules = useApi<ScoreRules>(score && `/scores/${score.id}/rules`);
  if (score && rules.data) {
    return mayEdit ? (
      <EditScore
        // Starts again with what the server has, after saving and when someone else changed it.
        key={JSON.stringify([score, rules.data.rules])}
        score={score}
        rules={rules.data}
        reload={() => {
          scores.reload();
          rules.reload();
        }}
      />
    ) : (
      <ShownScore score={score} rules={rules.data} />
    );
  }
  if (scores.data && !score) {
    return (
      <Page title={text.gone} back={back}>
        <Empty
          dot="look"
          icon={ChartLineUpIcon}
          title={text.gone}
          action={<Button onClick={() => void navigate(back)}>{text.toScores}</Button>}
        />
      </Page>
    );
  }
  return (
    <Page title={own.scores} back={back}>
      <Content {...((score ? rules : scores) as typeof rules)}>{() => null}</Content>
    </Page>
  );
}

/** For whoever may only see it. */
function ShownScore({ score, rules }: { score: Score; rules: ScoreRules }) {
  const text = useWords(scoreWords);
  const { number } = useLanguage();
  const shown = useShownTitle();
  const next = score.levels[1]?.least;
  return (
    <Page title={shown(score.title)} intro={score.description || undefined} back={back}>
      <div className="flex max-w-[640px] flex-col gap-8">
        <Details items={[{ name: text.apiName, value: <bdi dir="ltr">{score.name}</bdi> }]} />
        <Section title={text.levels} intro={text.levelsText}>
          <Details
            items={score.levels.map(({ title, least }) => ({
              name: shown(title),
              value:
                least !== null
                  ? text.fromPoints(least, number(least))
                  : next
                    ? text.below(number(next))
                    : text.everything,
            }))}
          />
        </Section>
        <ShownRules data={rules} />
        <AlsoChangedBy data={rules} />
      </div>
    </Page>
  );
}

interface Row {
  key: string;
  /** Without it, it is a new level. */
  id?: string;
  title: string;
  /** What someone typed. */
  least: string;
}

/** What other limits do. */
interface Moving {
  contacts: number;
  /** The segments with a rule about the levels, for who may see those. */
  segments: { id: string; name: string }[];
}

let lastKey = 0;

/**
 * The form for a score and its levels. It says what is wrong after the first try to save, and asks
 * first when other levels would move contacts.
 */
function EditScore({
  score,
  rules,
  reload,
}: {
  score: Score;
  rules: ScoreRules;
  reload: () => void;
}) {
  const text = useWords(scoreWords);
  const own = useWords(words);
  const navigate = useNavigate();
  const { number } = useLanguage();
  const shown = useShownTitle();
  const [first] = useState(() => ({
    title: shown(score.title),
    description: score.description,
    rows: score.levels.map(({ id, title, least }): Row => ({
      ...{ key: id, id, title: shown(title), least: String(least ?? '') },
    })),
    rules: rules.rules.map(toRow),
  }));
  const [values, setValues] = useState(first);
  const [checked, setChecked] = useState(false);
  /** How many contacts get another level, and who looks at that, when it has to be asked first. */
  const [moving, setMoving] = useState<Moving>();
  const { busy, run, error, problem, clear } = useTask();
  const typed = useKeepTyped(JSON.stringify(values) !== JSON.stringify(first));
  const add = useRef<HTMLButtonElement>(null);
  const { title, description, rows } = values;
  const change = (some: Partial<typeof values>) => setValues((before) => ({ ...before, ...some }));
  const changeRow = (key: string, some: Partial<Row>) =>
    change({ rows: rows.map((row) => (row.key === key ? { ...row, ...some } : row)) });

  /** What is wrong with a level. The lowest one has no limit. */
  function errorsOf({ key, title, least }: Row, place: number) {
    const others = rows.filter((row) => row.key !== key);
    const isSame = (one: string, other: string) =>
      one.trim().toLowerCase() === other.trim().toLowerCase();
    const isLimit = /^\d{1,10}$/.test(least) && +least >= 1 && +least <= 1_000_000_000;
    return {
      title: !title.trim()
        ? text.levelNoName
        : others.some((other) => isSame(other.title, title))
          ? text.levelSameName
          : undefined,
      least:
        place === 0
          ? undefined
          : !isLimit
            ? text.levelNoLimit
            : others.some((other) => other.least && +other.least === +least)
              ? text.levelSameLimit
              : undefined,
    };
  }
  const errors = rows.map(errorsOf);
  const isWrong =
    !title.trim() ||
    errors.some(({ title, least }) => title || least) ||
    values.rules.some(({ points }) => !readPoints(points));

  /** The levels for the server, from low to high. What nobody changed stays in its own language. */
  function levelsToSave() {
    const old = new Map(score.levels.map((level) => [level.id, level]));
    const titleOf = ({ id, title }: Row, was?: Level) =>
      was && id && title === shown(was.title) ? was.title : title;
    return rows
      .map((row, place) => ({
        ...(row.id && { id: row.id }),
        title: titleOf(row, old.get(row.id ?? '')),
        least: place ? +row.least : null,
      }))
      .toSorted((one, other) => (one.least ?? 0) - (other.least ?? 0));
  }

  async function save(isSure = false) {
    clear();
    setChecked(true);
    if (isWrong) {
      return;
    }
    const levels = levelsToSave();
    const hasOther = JSON.stringify(levels) !== JSON.stringify(score.levels.map(toSaved));
    await run(async () => {
      if (hasOther && !isSure) {
        const moving = await api<Moving>(`/scores/${score.id}/levels/try`, { json: { levels } });
        if (moving.contacts) {
          return setMoving(moving);
        }
      }
      await api(`/scores/${score.id}`, {
        method: 'PATCH',
        json: {
          ...(title !== first.title && { title }),
          ...(description !== first.description && { description }),
          ...(hasOther && { levels }),
          rules: changedRules(values.rules, rules.rules),
        },
      });
      setMoving(undefined);
      toast({ title: own.saved });
      reload();
    });
  }

  const isTitleTaken = error?.code === 'score-title-taken';
  const next = Math.min(...rows.slice(1).map(({ least }) => +least || Infinity));
  return (
    <Page
      title={shown(score.title)}
      back={back}
      actions={
        <>
          <Button kind="second" onClick={() => void navigate(back)}>
            {own.cancel}
          </Button>
          <Button form="score" type="submit" busy={busy && moving === undefined}>
            {own.save}
          </Button>
          <ScoreMenu
            score={score}
            onDeleted={() => {
              typed.saved();
              void navigate(back, { replace: true });
            }}
          />
        </>
      }
    >
      <form
        noValidate
        id="score"
        className="flex max-w-[640px] flex-col gap-8"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        {problem && !isTitleTaken && moving === undefined && <Notice tone="bad" title={problem} />}
        <div className="flex flex-col gap-5">
          <Field
            label={text.title}
            autoComplete="off"
            maxLength={60}
            value={title}
            error={
              checked && !title.trim() ? text.titleMissing : isTitleTaken ? problem : undefined
            }
            onChange={({ target }) => change({ title: target.value })}
          />
          <Field
            label={text.description}
            hint={text.descriptionHint}
            autoComplete="off"
            maxLength={500}
            value={description}
            onChange={({ target }) => change({ description: target.value })}
          />
          <Field disabled label={text.apiName} dir="ltr" value={score.name} />
        </div>
        <Section title={text.levels} intro={text.levelsText}>
          <ul className="flex flex-col gap-3">
            {rows.map((row, place) => {
              const wrong = checked ? errors[place] : undefined;
              const label = text.levelNumber(number(place + 1));
              return (
                <li key={row.key}>
                  <Card
                    role="group"
                    aria-label={label}
                    className="flex items-start gap-4 p-4! max-sm:flex-wrap"
                  >
                    <div className="min-w-0 grow max-sm:basis-40">
                      <Field
                        label={text.levelName}
                        autoFocus={!row.id}
                        autoComplete="off"
                        maxLength={60}
                        value={row.title}
                        error={wrong?.title}
                        onChange={({ target }) => changeRow(row.key, { title: target.value })}
                      />
                    </div>
                    {place === 0 ? (
                      <p className="w-52 self-center text-small text-text-muted max-sm:w-full">
                        {Number.isFinite(next) ? text.below(number(next)) : text.everything}
                      </p>
                    ) : (
                      <>
                        <div className="w-40">
                          <NumberField
                            label={text.from}
                            unit={text.points(+row.least)}
                            min={1}
                            step={1}
                            inputMode="numeric"
                            value={row.least}
                            error={wrong?.least}
                            onChange={({ target }) => changeRow(row.key, { least: target.value })}
                          />
                        </div>
                        <IconButton
                          type="button"
                          icon={TrashIcon}
                          className="mt-6.5"
                          label={text.removeLevel(row.title.trim() ? isolate(row.title) : label)}
                          onClick={() => {
                            change({ rows: rows.filter(({ key }) => key !== row.key) });
                            add.current?.focus();
                          }}
                        />
                      </>
                    )}
                  </Card>
                </li>
              );
            })}
          </ul>
          {rows.length < 10 && (
            <Button
              ref={add}
              type="button"
              kind="second"
              icon={PlusIcon}
              className="self-start"
              onClick={() =>
                change({ rows: [...rows, { key: `new ${++lastKey}`, title: '', least: '' }] })
              }
            >
              {text.addLevel}
            </Button>
          )}
        </Section>
        <Rules
          rows={values.rules}
          data={rules}
          isWrong={checked}
          onChange={(rules) => change({ rules })}
        />
        <AlsoChangedBy data={rules} />
      </form>
      {moving !== undefined && (
        <Dialog
          open
          title={text.moveTitle(moving.contacts, number(moving.contacts))}
          intro={text.moveText}
          onClose={() => setMoving(undefined)}
          onSubmit={() => void save(true)}
          actions={
            <>
              <Button type="button" kind="second" onClick={() => setMoving(undefined)}>
                {own.cancel}
              </Button>
              <Button busy={busy}>{own.save}</Button>
            </>
          }
        >
          {problem && <Notice tone="bad" title={problem} />}
          {moving.segments.length > 0 && (
            <Section title={text.moveSegments} intro={text.moveSegmentsText}>
              <List>
                {moving.segments.map(({ id, name }) => (
                  <ListItem key={id} title={name} />
                ))}
              </List>
            </Section>
          )}
        </Dialog>
      )}
      {typed.question}
    </Page>
  );
}

const toSaved = ({ id, title, least }: Level) => ({ id, title, least });
