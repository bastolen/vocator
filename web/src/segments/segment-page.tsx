import { EnvelopeSimpleIcon, FunnelSimpleIcon, LockIcon, PhoneIcon } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';

import { api, ApiError, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Avatar,
  Button,
  Code,
  Content,
  Empty,
  Glyph,
  KeepPlace,
  Notice,
  Page,
  PeopleDots,
  SaveBar,
  Stack,
  Tabs,
  TextLink,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { areSame, type RuleGroup } from '../../../server/src/rules.ts';
import { OwnCategories } from '../categories/own-categories.tsx';
import { useNameOf } from '../contacts/use-contacts.ts';
import { useKeepTyped } from '../form-screen.tsx';
import { lastAddress } from '../list-address.ts';
import { sure } from '../sure.ts';
import { useCommand } from '../terminal.ts';
import { usePhone } from '../use-phone.ts';
import { useTask } from '../use-task.ts';
import { useWhen } from '../when.ts';
import { words } from '../words.ts';
import { SegmentPeople, usePage } from './people.tsx';
import { focusOnWrong, isFinished, noRules, RuleEditor } from './rule-editor.tsx';
import { SegmentMenu } from './segment-menu.tsx';
import { SegmentOverview } from './segment-overview.tsx';
import { useAboutRules, type Segment, type Someone } from './use-segments.ts';
import { segmentWords } from './words.ts';

const list = '/segments';

export function SegmentPage() {
  const { id } = useParams();
  return <LoadedSegment key={id} id={sure(id)} />;
}

function LoadedSegment({ id }: { id: string }) {
  const text = useWords(segmentWords);
  const own = useWords(words);
  const navigate = useNavigate();
  const { error, ...segment } = useApi<Segment>(`/segments/${id}`);
  if (segment.data) {
    return <OneSegment segment={segment.data} reload={segment.reload} />;
  }
  const isGone = error instanceof ApiError && [400, 404].includes(error.status);
  return (
    <Page title={isGone ? text.gone : own.segments} back={lastAddress(list)}>
      {isGone ? (
        <Empty
          dot="look"
          icon={FunnelSimpleIcon}
          title={text.gone}
          action={<Button onClick={() => navigate(lastAddress(list))}>{text.toSegments}</Button>}
        >
          {text.goneText}
        </Empty>
      ) : (
        <Content {...segment} kind="text">
          {() => null}
        </Content>
      )}
    </Page>
  );
}

const parts = ['overview', 'rules', 'people'] as const;
type Part = (typeof parts)[number];

/** The page of one segment: the overview, the people in it and its rules. */
function OneSegment({ segment, reload }: { segment: Segment; reload: () => void }) {
  const text = useWords(segmentWords);
  const own = useWords(words);
  const navigate = useNavigate();
  const phone = usePhone();
  const { may } = useUser();
  const about = useAboutRules();
  const [values, setValues] = useSearchParams();
  const [draft, setDraft] = useState<RuleGroup>();
  const [tried, setTried] = useState(false);
  const { busy, run, problem, clear } = useTask();
  const { closed } = segment;
  const saved = segment.rules ?? noRules;
  const rules = draft ?? saved;
  const changed = draft !== undefined && !areSame(draft, saved);
  const typed = useKeepTyped(changed);
  const mayEdit = may('segments.edit') && !closed;
  const seesPeople = may('contacts.view') && !closed;
  const shown = parts.filter((part) => seesPeople || part === 'overview' || part === 'rules');
  const tab = shown.find((part) => part === values.get('tab')) ?? 'overview';
  const goTo = (tab: Part) => setValues(tab === 'overview' ? {} : { tab });
  function edit(next: RuleGroup | undefined) {
    clear();
    setTried(false);
    setDraft(next);
  }
  const undo = () => edit(undefined);
  /** The focus goes to what is not finished, as soon as the rules show. */
  const [wanted, setWanted] = useState(false);
  useEffect(() => {
    if (!wanted || tab !== 'rules') {
      return;
    }
    const frame = requestAnimationFrame(() => {
      setWanted(false);
      focusOnWrong();
    });
    return () => cancelAnimationFrame(frame);
  }, [wanted, tab]);
  async function save() {
    if (!(draft && about.data && isFinished(draft, about.data.subjects))) {
      setTried(true);
      if (tab !== 'rules') {
        goTo('rules');
      }
      return setWanted(true);
    }
    const json = { rules: draft };
    if (!(await run(() => api(`/segments/${segment.id}`, { method: 'PATCH', json })))) {
      return;
    }
    toast({ title: own.saved });
    reload();
  }

  const editor = closed ? (
    <Notice icon={LockIcon} title={text.closedTitle} stacked>
      {text.closedText}
    </Notice>
  ) : (
    <Content {...about} kind="form">
      {(about) => (
        <Stack>
          {rules.rules.length ? (
            <h2 className="text-lead font-semibold">{text.everyone}</h2>
          ) : (
            <div>
              <p>{text.noRules}</p>
              {mayEdit && <p className="text-text-muted">{text.noRulesText}</p>}
            </div>
          )}
          <RuleEditor
            about={about}
            segmentId={segment.id}
            tried={tried}
            disabled={!mayEdit}
            value={rules}
            onChange={edit}
          />
        </Stack>
      )}
    </Content>
  );
  const wrong = problem ?? (tried && text.notFinishedTitle);
  return (
    <div className="flex min-h-full max-lg:flex-col">
      <div className="min-w-0 grow">
        <Page
          title={segment.name}
          intro={segment.description ? <bdi>{segment.description}</bdi> : undefined}
          back={lastAddress(list)}
          actions={
            <SegmentMenu
              segment={segment}
              onChanged={reload}
              onDeleted={() => {
                typed.saved();
                void navigate(lastAddress(list), { replace: true });
              }}
            />
          }
        >
          <Tabs<Part>
            label={text.partsOf}
            value={tab}
            onChange={goTo}
            tabs={shown.map((id) => ({ id, title: text[id] }))}
          >
            {tab === 'overview' ? (
              <Stack gap="large">
                <SegmentOverview {...{ segment, mayEdit }} onRules={() => goTo('rules')} />
                <OwnCategories kind="segments" id={segment.id} />
              </Stack>
            ) : tab === 'rules' ? (
              editor
            ) : (
              <SegmentPeople segment={segment} onChanged={reload} />
            )}
          </Tabs>
          {wrong && <Notice tone="bad" title={wrong} />}
          {phone && <SaveBar changed={changed} busy={busy} onSave={save} onUndo={undo} />}
        </Page>
      </div>
      <aside
        data-surface="wine"
        aria-label={text.people}
        className="flex w-[400px] shrink-0 flex-col gap-7 px-10 py-7 max-lg:w-full max-lg:px-8 max-sm:px-4"
      >
        {mayEdit && !phone && (
          <div className="flex min-h-[38px] justify-end gap-2.5">
            <KeepPlace show={changed}>
              <Button kind="second" disabled={busy} onClick={undo}>
                {text.undo}
              </Button>
            </KeepPlace>
            {(changed || tab === 'rules') && (
              <Button disabled={!changed} busy={busy} onClick={save}>
                {text.save}
              </Button>
            )}
          </div>
        )}
        <Numbers segment={segment} />
        {seesPeople && segment.people > 0 && <Newest key={segment.people} segment={segment} />}
      </aside>
      {typed.question}
    </div>
  );
}

/** How many contacts one dot is, so there are never too many of them. */
function dotOf(all: number) {
  const steps = [1, 2, 5];
  for (let ten = 1; ; ten *= 10) {
    const step = steps.find((step) => all / (step * ten) <= 400);
    if (step) {
      return step * ten;
    }
  }
}

/** The last count, and when that was. Nothing is counted while someone changes the rules. */
function Numbers({ segment }: { segment: Segment }) {
  const text = useWords(segmentWords);
  const { number } = useLanguage();
  const when = useWhen();
  const whole = useCommand();
  const { people, withEmail, withPhone, all, joined, left, updatedAt, rulesChangedAt } = segment;
  const dot = dotOf(all);
  // Someone in it always has a dot, and so has someone who is not.
  const dots = Math.ceil(all / dot);
  const filled = people === all ? dots : Math.min(dots - 1, Math.ceil(people / dot));
  const hasRules = !segment.rules || segment.rules.rules.length > 0;
  return (
    <div className="flex flex-col gap-5">
      <p className="text-lead">
        <span className="block font-display text-[64px] leading-[72px] font-bold tabular-nums">
          {number(people)}
        </span>
        {text.inIt(people)} {people > 0 && dot > 1 && text.oneDot(number(dot))}
      </p>
      {people > 0 && (
        <PeopleDots
          label={text.dots(number(people), number(all))}
          filled={filled}
          open={dots - filled}
          perRow={20}
          size={10}
        />
      )}
      {people > 0 && (
        <ul className="flex flex-col gap-2">
          {[
            { icon: EnvelopeSimpleIcon, count: withEmail, have: text.haveEmail(withEmail) },
            { icon: PhoneIcon, count: withPhone, have: text.havePhone(withPhone) },
          ].map(({ icon, count, have }) => (
            <li key={have} className="flex items-center gap-2.5">
              <Glyph icon={icon} size={18} className="text-text-muted" />
              <span>
                <strong className="font-semibold tabular-nums">{number(count)}</strong> {have}
              </span>
            </li>
          ))}
        </ul>
      )}
      {updatedAt ? (
        <div className="text-text-muted">
          <p>{text.lastUpdate(when.moment(updatedAt))}</p>
          <p>{text.lastMoves(number(joined), number(left))}</p>
          {rulesChangedAt > updatedAt && <p className="mt-3 text-text">{text.changedSince}</p>}
        </div>
      ) : (
        hasRules && (
          <div className="flex flex-col gap-2.5">
            <h2 className="font-semibold">{text.neverTitle}</h2>
            <p className="text-text-muted">{text.neverText}</p>
            <Code>{whole('segment:update')}</Code>
          </div>
        )
      )}
    </div>
  );
}

function Newest({ segment }: { segment: Segment }) {
  const text = useWords(segmentWords);
  const nameOf = useNameOf();
  const { data } = usePage<{ people: Someone[] }>(`/segments/${segment.id}/people`, {});
  if (!data?.people.length) {
    return null;
  }
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-semibold">{text.newest}</h2>
      <ul className="flex flex-wrap gap-2">
        {data.people.slice(0, 6).map((person) => (
          <li key={person.id}>
            <TextLink alone to={`/contacts/${person.id}`} title={nameOf(person)}>
              <Avatar name={nameOf(person)} size={38} />
              <span className="sr-only">{nameOf(person)}</span>
            </TextLink>
          </li>
        ))}
      </ul>
    </section>
  );
}
