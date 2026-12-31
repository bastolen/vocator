import {
  ArrowsInLineVerticalIcon,
  ArrowsMergeIcon,
  ArrowsOutLineVerticalIcon,
  ArrowsSplitIcon,
  CaretDownIcon,
  ChartLineUpIcon,
  CookieIcon,
  CursorClickIcon,
  DotsThreeIcon,
  EnvelopeOpenIcon,
  EnvelopeSimpleIcon,
  EyeIcon,
  FileArrowDownIcon,
  FileArrowUpIcon,
  FlowArrowIcon,
  FunnelSimpleIcon,
  GlobeIcon,
  IdentificationBadgeIcon,
  ListChecksIcon,
  MegaphoneIcon,
  NoteIcon,
  PaperPlaneTiltIcon,
  PencilSimpleIcon,
  ProhibitIcon,
  PuzzlePieceIcon,
  QuestionIcon,
  RobotIcon,
  ShieldCheckIcon,
  TagIcon,
  TrashIcon,
  UserCircleIcon,
  UserPlusIcon,
  WarningIcon,
  WebhooksLogoIcon,
  UsersThreeIcon,
  SignInIcon,
  SignOutIcon,
} from '@phosphor-icons/react';
import { createElement, Fragment, useEffect, useRef, useState, type ReactNode } from 'react';

import { useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  canOpen,
  Changes,
  Content,
  Glyph,
  IconButton,
  Menu,
  Section,
  Stack,
  Tag,
  TextLink,
  Timeline,
  useLanguage,
  useWords,
  type TimelineEvent,
  type TimelineReason,
} from '@vocator/ui-kit';

import type { Match } from '../../../server/src/contact-events.ts';
import type { FieldValue } from '../../../server/src/field-types.ts';
import { runsOf } from '../../../server/src/timeline-runs.ts';
import type { ShownDevice } from '../../../server/src/timeline.ts';
import type { VisitEvent } from '../../../server/src/website-visits.ts';
import { RunSteps, runState } from '../campaigns/run-steps.tsx';
import { campaignWords } from '../campaigns/words.ts';
import { ShownValue } from '../fields/field-value.tsx';
import type { ContactField } from '../fields/use-fields.ts';
import { ShownAnswer, useTitleOf } from '../forms/shown-answer.tsx';
import { useContactEventTypes } from '../plugin-parts.tsx';
import { useShownTitle } from '../scores/use-scores.ts';
import { sure } from '../sure.ts';
import { useWhen } from '../when.ts';
import { words } from '../words.ts';
import { DeleteNote, NoteForm } from './note-dialogs.tsx';
import { SentEmailDialog } from './send-email.tsx';
import { sentWords } from './sent-words.ts';
import { timelineWords } from './timeline-words.ts';
import type { OneContact } from './use-contacts.ts';
import { useTimeline, type ContactEvent, type Only } from './use-timeline.ts';
import { contactWords } from './words.ts';

/** Everything that happened with a contact, newest first, with the notes of colleagues. */
export function ContactTimeline({
  contact,
  fields,
}: {
  contact: OneContact;
  /** Empty until they are loaded. */
  fields?: ContactField[];
}) {
  const text = useWords(timelineWords);
  const { number } = useLanguage();
  const when = useWhen();
  const plugins = useContactEventTypes();
  const { may } = useUser();
  const [only, setOnly] = useState<Only>('');
  const [open, setOpen] = useState<{
    kind: 'write' | 'edit' | 'delete' | 'email';
    event?: ContactEvent;
  }>();
  const timeline = useTimeline(contact, only);
  const toItem = useItem(fields ?? [], (kind, event) => setOpen({ kind, event }));
  const list = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLParagraphElement>(null);
  /** Whether someone just asked for older events, so the keyboard can go on when that was all. */
  const wantsOlder = useRef(false);
  const { data, waiting } = timeline;
  /** The ids of the items that someone opened. */
  const [opened, setOpened] = useState<string[]>([]);
  const [said, setSaid] = useState('');
  const items = itemsOf(data?.events ?? []).map((events) => ({
    ...{ at: sure(events[0]).at, item: toItem(events) },
  }));
  const foldable = items.filter(({ item }) => canOpen(item)).map(({ item }) => item.id);
  const allOpen = foldable.every((id) => opened.includes(id));

  useEffect(() => {
    if (waiting || !wantsOlder.current) {
      return;
    }
    wantsOlder.current = false;
    if (!data?.more) {
      end.current?.focus();
    }
  }, [waiting, data]);

  const choices: Only[] = [
    ...(['', 'people', 'notes', 'changes'] as const),
    ...(may('segments.view') ? ['segments' as const] : []),
    ...(may('scores.view') ? ['scores' as const] : []),
    ...(may('campaigns.view') ? ['campaigns' as const] : []),
    ...(may('emails.view') ? ['emails' as const] : []),
    ...(may('forms.view') ? ['forms' as const] : []),
    'visits',
    ...(plugins.length ? ['plugins' as const] : []),
  ];
  const nameOf = (choice: Only) =>
    data ? `${text.only[choice]} (${number(data.counts[choice || 'all'])})` : text.only[choice];
  const close = () => setOpen(undefined);
  const dialog = { contactId: contact.id, onClose: close };
  return (
    <Section
      title={text.timeline}
      actions={
        <>
          {foldable.length > 0 && (
            <Button
              kind="quiet"
              icon={allOpen ? ArrowsInLineVerticalIcon : ArrowsOutLineVerticalIcon}
              className="sm:-my-1.5"
              onClick={() => {
                setOpened(allOpen ? [] : foldable);
                setSaid(allOpen ? text.allFolded : text.allOpen);
              }}
            >
              {allOpen ? text.foldAll : text.openAll}
            </Button>
          )}
          <Menu
            align="end"
            items={choices.map((choice) => ({
              ...{ label: nameOf(choice), checked: choice === only },
              onSelect: () => {
                timeline.restart();
                setOnly(choice);
              },
            }))}
            trigger={(open) => (
              // The heading stays level with the one beside it.
              <Button
                {...open}
                kind="second"
                className="sm:-my-1.5"
                aria-label={`${text.show}: ${text.only[only]}`}
              >
                {text.only[only]}
                <Glyph icon={CaretDownIcon} size={12} />
              </Button>
            )}
          />
          {contact.mayEdit && (
            <Button
              kind="second"
              icon={NoteIcon}
              className="sm:-my-1.5"
              onClick={() => setOpen({ kind: 'write' })}
            >
              {text.writeNote}
            </Button>
          )}
        </>
      }
    >
      <p role="status" className="sr-only">
        {said}
      </p>
      <div ref={list} tabIndex={-1} className="min-w-0 rounded-control outline-offset-4">
        <Content state={timeline.state} data={data} onRetry={timeline.onRetry}>
          {({ events, more }) => (
            <Stack gap="large">
              <p role="status" className="sr-only">
                {text.shown(items.length, number(items.length))}
              </p>
              {events.length ? (
                <Timeline
                  open={opened}
                  onOpen={(ids) => {
                    setOpened(ids);
                    setSaid('');
                  }}
                  days={[...Map.groupBy(items, ({ at }) => when.heading(new Date(at)))].map(
                    ([title, items]) => ({ title, events: items.map(({ item }) => item) }),
                  )}
                />
              ) : (
                <p className="text-text-muted">{text.nothing}</p>
              )}
              {more ? (
                <Button
                  kind="second"
                  busy={waiting}
                  className="self-start"
                  onClick={() => {
                    wantsOlder.current = true;
                    timeline.showOlder();
                  }}
                >
                  {text.showOlder}
                </Button>
              ) : (
                events.length > 0 && (
                  <p ref={end} tabIndex={-1} className="rounded-control text-text-muted">
                    {text.noOlder}
                  </p>
                )
              )}
            </Stack>
          )}
        </Content>
      </div>
      {(open?.kind === 'write' || open?.kind === 'edit') && (
        <NoteForm
          {...dialog}
          note={open.event}
          onDone={() => {
            close();
            // Otherwise the new note is not there to see.
            if (only !== 'notes') {
              setOnly('');
            }
            timeline.reload();
          }}
        />
      )}
      {open?.kind === 'email' && (
        <SentEmailDialog
          contactId={contact.id}
          sent={sure(sure(sure(open.event).details.email).sent)}
          onClose={close}
        />
      )}
      {open?.kind === 'delete' && (
        <DeleteNote
          {...dialog}
          noteId={sure(open.event).id}
          onDone={() => {
            close();
            timeline.reload();
            // The menu of the note goes away, so the keyboard waits here.
            setTimeout(() => list.current?.focus());
          }}
        />
      )}
    </Section>
  );
}

/** Keeps a name from mixing up the direction of the sentence around it, as `<bdi>` does. */
const isolate = (name: string) => `\u2068${name}\u2069`;

/** What a website sent with its own event, such as `product: Mug`. */
const valuesOf = (details: Record<string, string>) => {
  const all = Object.entries(details);
  return all.length > 0 && <bdi>{all.map(([name, value]) => `${name}: ${value}`).join(', ')}</bdi>;
};

/** Such as `utm_source=newsletter`, as it was in the address. */
const utmOf = (utm: Partial<Record<string, string>>) => (
  <span className="flex flex-col">
    {Object.entries(utm).map(([name, value]) => (
      <bdi key={name} dir="ltr">{`${name}=${value}`}</bdi>
    ))}
  </span>
);

/** The names of the languages in the `Accept-Language` header, in the order that someone wants them. */
function languagesOf(header: string, locale: string) {
  const names = new Intl.DisplayNames(locale, { type: 'language' });
  const codes = header.split(',').map((part) => sure(part.split(';')[0]).trim());
  return [
    ...new Set(
      // Anyone can send anything here, and only a code such as `nl-BE` has a name.
      codes
        .filter((code) => /^[a-z]{2,3}(-[a-z]{4})?(-([a-z]{2}|\d{3}))?$/i.test(code))
        .map((code) => names.of(code) ?? code),
    ),
  ];
}

/** What belongs together becomes one item, but joining and leaving a segment never do. */
const itemsOf = (events: ContactEvent[]) =>
  runsOf(events).flatMap((run) => [...Map.groupBy(run, ({ kind }) => kind).values()]);

/**
 * Turns what happened into an item in the language of the reader. For a new kind of event, say here
 * what happened, and in `useReason` who did it or what caused it.
 */
function useItem(
  fields: ContactField[],
  onOpen: (kind: 'edit' | 'delete' | 'email', event: ContactEvent) => void,
) {
  const text = useWords(timelineWords);
  const own = useWords(words);
  const { locale, language, date, number } = useLanguage();
  const reasonOf = useReason(fields);
  const changesOf = useChanges(fields);
  const plugins = useContactEventTypes();
  const titleOf = useTitleOf();
  const sent = useWords(sentWords);
  const ofCampaign = useWords(campaignWords);
  const nameOf = useShownTitle();
  const moment = (at: string) => date(at, { dateStyle: 'long', timeStyle: 'short' });
  const listOf = (names: string[]) =>
    new Intl.ListFormat(locale, { type: 'unit' }).format(names.map(isolate));

  /** The time is enough, unless it arrived on another day. */
  function arrivedOf(sentAt: string, at: string) {
    const day = (moment: string) => date(moment, { dateStyle: 'short' });
    return day(at) === day(sentAt)
      ? sent.arrived(date(at, { timeStyle: 'short' }))
      : sent.arrivedOn(moment(at));
  }

  /** What Vocator knows about the device, with the name of each part. */
  function didOf({ kind, name }: VisitEvent) {
    const { did } = text;
    if (kind === 'link' || kind === 'download') {
      return did[kind](isolate(name));
    }
    if (kind === 'search') {
      return name ? did.searchFor(isolate(name)) : did.search;
    }
    return kind === 'event' ? <bdi>{name}</bdi> : did.bottom;
  }

  function deviceOf(device?: ShownDevice) {
    if (!device) {
      return [];
    }
    const { kind, browser, system, address } = device;
    const languages = languagesOf(device.languages, locale);
    return [
      {
        name: text.device,
        now: listOf([
          text.devices[kind],
          ...(browser ? [browser] : []),
          ...(system ? [system] : []),
        ]),
      },
      ...(languages.length ? [{ name: text.languages, now: listOf(languages) }] : []),
      ...(address ? [{ name: text.address, now: <bdi dir="ltr">{address}</bdi> }] : []),
    ];
  }

  /** The changes of an event: their names always show, and someone can open the values. */
  function changed(event: ContactEvent, isNamed = false) {
    const { addedTags = [], removedTags = [] } = event.details;
    const changes = changesOf(event);
    const names = [...new Set(changes.map(({ name }) => name))];
    return {
      detail: stack(
        !isNamed && listOf(names),
        addedTags.length + removedTags.length > 0 && (
          <Tags>
            {addedTags.map((tag) => (
              <Tag key={`added ${tag}`} wrap change="added">
                {tag}
              </Tag>
            ))}
            {removedTags.map((tag) => (
              <Tag key={`removed ${tag}`} wrap change="removed">
                {tag}
              </Tag>
            ))}
          </Tags>
        ),
      ),
      ...(changes.length > 0 && {
        fold: {
          ...{ show: text.showChanges, hide: text.hideChanges },
          content: <Changes items={changes} />,
        },
      }),
    };
  }

  /**
   * The title, icon and details for one event, or for several of the same kind that show as one.
   */
  function shape(events: ContactEvent[]): Omit<TimelineEvent, 'id' | 'time' | 'why' | 'actions'> {
    const event = sure(events[0]);
    const { kind, details, note, changedAt } = event;
    const other = isolate(event.other || details.merged || text.anotherContact);
    if (kind === 'segment.joined' || kind === 'segment.left') {
      const isJoined = kind === 'segment.joined';
      const names = events.map(({ details }) => details.segment ?? '');
      const icon = FunnelSimpleIcon;
      if (names.length === 1) {
        return { icon, title: (isJoined ? text.joined : text.left)(isolate(sure(names[0]))) };
      }
      return {
        ...{ icon, title: (isJoined ? text.joinedMany : text.leftMany)(number(names.length)) },
        detail: (
          <Tags>
            {names.map((name, index) => (
              // eslint-disable-next-line react/no-array-index-key -- The same one can be there twice, and it has no state.
              <Tag key={index} wrap>
                {name}
              </Tag>
            ))}
          </Tags>
        ),
      };
    }
    if (kind === 'score.changed' || kind === 'score.level') {
      const score = isolate(nameOf(details.score?.title ?? ''));
      const [from, to] = (details.level ?? ['', '']).map((level) => isolate(nameOf(level)));
      return {
        title:
          kind === 'score.level'
            ? text.level(score, sure(from), sure(to))
            : text.scoreChanged(score),
        icon: ChartLineUpIcon,
      };
    }
    if (kind === 'score.left-out' || kind === 'score.let-in') {
      return kind === 'score.let-in'
        ? { title: text.letIn, icon: ChartLineUpIcon }
        : { title: text.leftOut, icon: ProhibitIcon };
    }
    if (kind === 'contact.added') {
      return { title: text.added, icon: UserPlusIcon, ...changed(event) };
    }
    if (kind === 'visitor.visited') {
      const { visit, device } = event;
      const website = isolate(details.website ?? '');
      const time = (at: string) => date(at, { timeStyle: 'short' });
      return {
        title: visit
          ? text.visited(website, visit.count, number(visit.count))
          : text.visitGone(website),
        icon: GlobeIcon,
        ...(visit && {
          fold: {
            ...{ show: text.showVisit, hide: text.hideVisit },
            content: (
              <span className="flex flex-col gap-3">
                <Changes
                  items={[
                    ...visit.pages.map(({ at, address, title }) => ({
                      ...{ at, now: <bdi>{title || address}</bdi> },
                      before: title && <bdi dir="ltr">{address}</bdi>,
                    })),
                    ...visit.events.map((one) => ({
                      ...{ at: one.at, now: didOf(one) },
                      before: valuesOf(one.details),
                    })),
                  ]
                    .toSorted((one, other) => Date.parse(one.at) - Date.parse(other.at))
                    .map(({ at, ...item }) => ({ name: time(at), ...item }))}
                />
                {visit.count > visit.pages.length && (
                  <span className="text-small text-text-muted">
                    {text.morePages(
                      visit.count - visit.pages.length,
                      number(visit.count - visit.pages.length),
                    )}
                  </span>
                )}
                {visit.eventCount > visit.events.length && (
                  <span className="text-small text-text-muted">
                    {text.moreEvents(
                      visit.eventCount - visit.events.length,
                      number(visit.eventCount - visit.events.length),
                    )}
                  </span>
                )}
                <Changes
                  items={[
                    ...(Object.keys(visit.utm).length
                      ? [{ name: text.campaignValues, now: utmOf(visit.utm) }]
                      : []),
                    ...deviceOf(device),
                  ]}
                />
              </span>
            ),
          },
        }),
      };
    }
    if (kind === 'visitor.recognized') {
      const { detail, ...more } = changed(event);
      return {
        ...{
          title: text.recognized(isolate(details.website ?? '')),
          icon: IdentificationBadgeIcon,
        },
        ...{ detail: stack(details.wasAnonymous && text.wasAnonymous, detail), ...more },
      };
    }
    if (kind === 'visitor.forgotten') {
      return { title: text.forgotten, icon: TrashIcon };
    }
    if (kind === 'visitor.agreed' || kind === 'visitor.withdrew') {
      const website = isolate(details.website ?? '');
      return kind === 'visitor.agreed'
        ? { title: text.agreed(website), icon: CookieIcon }
        : { title: text.withdrew(website), icon: ProhibitIcon };
    }
    if (kind === 'note') {
      return {
        ...{ title: text.note, icon: NoteIcon, text: note ?? '' },
        detail: changedAt && text.edited(moment(changedAt)),
      };
    }
    if (kind === 'contact.merged') {
      const isNameless = details.wasAnonymous && !event.other && !details.merged;
      const title = text.merged(isNameless ? text.anAnonymous : other);
      return { title, icon: ArrowsMergeIcon, ...changed(event) };
    }
    if (kind === 'contact.different') {
      return details.different
        ? { title: text.different(other), icon: ArrowsSplitIcon }
        : { title: text.sameAfterAll(other), icon: ArrowsMergeIcon };
    }
    if (kind === 'contact.exported') {
      const { exported = 1, form } = details;
      const title = form
        ? text.exportedAnswers(isolate(form.name), number(exported), exported)
        : text.exported(exported, number(exported));
      return { title, icon: FileArrowDownIcon };
    }
    if (kind in text.contactable) {
      const isBack = kind === 'contact.subscribed' || kind === 'contact.unblocked';
      return {
        title: text.contactable[kind as keyof typeof text.contactable],
        icon: isBack ? EnvelopeSimpleIcon : ProhibitIcon,
      };
    }
    if (kind === 'email.opened' || kind === 'email.clicked') {
      const { email, click, automatic } = details;
      const fold = event.device && {
        ...{ show: text.showDevice, hide: text.hideDevice },
        content: <Changes items={deviceOf(event.device)} />,
      };
      const name = isolate(email?.name ?? '');
      if (kind === 'email.opened') {
        return { title: sent.opened(name), icon: EnvelopeOpenIcon, ...(fold && { fold }) };
      }
      if (automatic) {
        return {
          ...{ title: sent.checked(name), icon: ShieldCheckIcon },
          detail: sent.checkedText(automatic, number(automatic)),
        };
      }
      return {
        ...{ title: sent.clicked(name), icon: CursorClickIcon },
        detail:
          click &&
          stack(
            <bdi dir="ltr" className="wrap-anywhere">
              {click.link}
            </bdi>,
            event.opened && (
              <span>
                {sent.openedAddress}{' '}
                <bdi dir="ltr" className="wrap-anywhere">
                  {event.opened}
                </bdi>
              </span>
            ),
          ),
        ...(fold && { fold }),
      };
    }
    if (kind === 'email.bounced' || kind === 'email.spam') {
      const { email, bounce } = details;
      const name = isolate(email?.name ?? '');
      if (kind === 'email.spam') {
        return { title: sent.spam(name), icon: WarningIcon };
      }
      return {
        ...{ title: sent.bounced(name), icon: WarningIcon },
        detail: bounce && sent.bounceReasons[bounce.reason],
        ...(bounce?.answer && {
          fold: {
            ...{ show: sent.showAnswer, hide: sent.hideAnswer },
            content: (
              <bdi dir="ltr" className="wrap-anywhere">
                {bounce.answer}
              </bdi>
            ),
          },
        }),
      };
    }
    if (kind.startsWith('email.')) {
      const status = kind.slice('email.'.length) as keyof typeof sent.events;
      const { email, problem, held } = details;
      const name = isolate(email?.name ?? '');
      return {
        ...{ title: sent.events[status](name), icon: PaperPlaneTiltIcon },
        detail: stack(
          email?.version !== undefined && sent.version(number(email.version)),
          event.arrivedAt && arrivedOf(event.at, event.arrivedAt),
          held && <bdi>{held.texts?.[language] ?? held.text}</bdi>,
          problem && sent.problems[problem as keyof typeof sent.problems],
          status === 'waiting' && sent.triesAgain,
          status === 'unclear' && sent.notAgain,
          // Only what may have arrived can be shown again.
          email?.sent && (status === 'sent' || status === 'unclear') && (
            <Button
              kind="second"
              size="small"
              icon={EyeIcon}
              aria-label={sent.viewOf(name, moment(event.at))}
              onClick={() => onOpen('email', event)}
            >
              {sent.view}
            </Button>
          ),
        ),
      };
    }
    if (kind === 'campaign.taken-out') {
      return {
        title: ofCampaign.takenOut(isolate(sure(details.campaign).name)),
        icon: SignOutIcon,
      };
    }
    if (kind === 'campaign.started') {
      const { run } = event;
      return {
        ...{
          title: ofCampaign.startedRun(isolate(sure(details.campaign).name)),
          icon: FlowArrowIcon,
        },
        detail: run && runState(run, ofCampaign),
        ...(run && {
          fold: {
            ...{ show: ofCampaign.showRun, hide: ofCampaign.hideRun },
            content: <RunSteps run={run} />,
          },
        }),
      };
    }
    if (kind === 'form.sent') {
      const { answers = [] } = event;
      const changes = changesOf(event);
      const { fold: _, detail: tags } = changed(event, true);
      return {
        ...{ title: text.sent(isolate(details.form?.name ?? '')), icon: ListChecksIcon },
        detail: stack(
          changes.length > 0 && text.manyChanged(changes.length, number(changes.length)),
          tags,
        ),
        ...(answers.length + changes.length > 0 && {
          fold: {
            ...(answers.length
              ? { show: text.showAnswers, hide: text.hideAnswers }
              : { show: text.showChanges, hide: text.hideChanges }),
            content: (
              <span className="flex flex-col gap-3">
                {answers.length > 0 && (
                  <Changes
                    items={answers.map((answer) => ({
                      name: <bdi>{titleOf(answer)}</bdi>,
                      now: <ShownAnswer answer={answer} />,
                    }))}
                  />
                )}
                {changes.length > 0 && (
                  <>
                    {answers.length > 0 && (
                      <span className="text-small font-semibold">{text.inContact}</span>
                    )}
                    <Changes items={changes} />
                  </>
                )}
              </span>
            ),
          },
        }),
      };
    }
    if (kind === 'contact.changed') {
      const { main = {}, fields = {}, owner, addedTags = [], removedTags = [] } = details;
      const names = changesOf(event).map(({ name }) => name);
      const count = Object.keys({ ...main, ...fields }).length;
      if (!count && owner) {
        const title = owner[1] ? text.newOwner(isolate(owner[1])) : text.noOwner;
        const { fold, ...rest } = changed(event, true);
        // Without an owner before, there is nothing more to say.
        return { title, icon: UserCircleIcon, ...rest, ...(owner[0] && { fold }) };
      }
      if (!count && addedTags.length + removedTags.length > 0) {
        return { title: text.changedTags, icon: TagIcon, ...changed(event) };
      }
      return {
        title:
          names.length === 0
            ? text.changed
            : names.length === 1
              ? text.oneChanged(isolate(sure(names[0])))
              : text.manyChanged(names.length, number(names.length)),
        ...{ icon: PencilSimpleIcon, ...changed(event, names.length === 1) },
      };
    }
    const { what = '', detail } = details;
    const plugin = plugins.find(({ id }) => id === kind);
    const places: Record<string, string> = {
      who: isolate(event.userName ?? plugin?.pluginName ?? ''),
      what: what && isolate(what),
    };
    return {
      // A plugin that was removed took its words along.
      title: plugin
        ? plugin.title.replace(/\{(who|what)\}/g, (_, place: string) => sure(places[place]))
        : text.pluginGone,
      detail: stack(
        !plugin && what && <bdi>{what}</bdi>,
        detail && <bdi className="whitespace-pre-line">{detail}</bdi>,
      ),
      icon: PuzzlePieceIcon,
    };
  }

  /** The points that it gave, on a line about anything. */
  const pointsOf = (events: ContactEvent[]) =>
    events
      .flatMap(({ details }) => details.points ?? [])
      .map((points) => {
        const score = isolate(nameOf(points.title));
        return 'set' in points
          ? text.pointsSet(score, number(points.set))
          : text.points(number(points.add, { signDisplay: 'always' }), score);
      });

  return (events: ContactEvent[]): TimelineEvent => {
    const event = sure(events[0]);
    const { title, detail, ...rest } = shape(events);
    const points = pointsOf(events);
    const items = [
      ...(event.mayEdit
        ? [{ label: text.editNote, icon: PencilSimpleIcon, onSelect: () => onOpen('edit', event) }]
        : []),
      ...(event.mayDelete
        ? [
            {
              ...{ label: text.deleteNote, icon: TrashIcon, danger: true },
              onSelect: () => onOpen('delete', event),
            },
          ]
        : []),
    ];
    return {
      ...rest,
      detail: points.length
        ? stack(
            detail,
            <Tags>
              {points.map((words, index) => (
                // eslint-disable-next-line react/no-array-index-key -- The same one can be there twice, and it has no state.
                <Tag key={index} wrap>
                  {words}
                </Tag>
              ))}
            </Tags>,
          )
        : detail,
      id: event.id,
      title: <bdi>{title}</bdi>,
      why: reasonOf(event),
      time: date(event.at, { timeStyle: 'short' }),
      actions: items.length > 0 && (
        <Menu
          align="end"
          items={items}
          trigger={(open) => (
            <IconButton
              {...open}
              icon={DotsThreeIcon}
              label={own.moreFor(text.noteOf(moment(event.at)))}
            />
          )}
        />
      ),
    };
  };
}

/** Who did it, or what caused it when nobody did. An old event may not know. */
function useReason(fields: ContactField[]) {
  const text = useWords(timelineWords);
  const sent = useWords(sentWords);
  const own = useWords(words);
  const contact = useWords(contactWords);
  const { locale, number, language } = useLanguage();
  const names = new Intl.ListFormat(locale);
  const plugins = useContactEventTypes();

  /** Why it was this contact, or why another one was added. */
  function matchText(isAdded: boolean, { by, fields: names = [] }: Match) {
    const inRule: Record<string, string> = {
      ...{ first_name: contact.firstName, last_name: contact.lastName },
      ...{ email: own.email, phone: contact.phone },
    };
    const titles = names.map(
      (name) =>
        inRule[name] ?? fields.find((field) => field.name === name)?.title ?? text.deletedField,
    );
    const sentence = { ...text.matched, ...(isAdded && text.looksLike) }[by];
    return typeof sentence === 'string' ? sentence : sentence(titles.map(isolate).join(' + '));
  }

  return ({ kind, userName, details, visit }: ContactEvent): TimelineReason => {
    const { broadcast, bulk, reason, match, cause, because, why, bounce, reportedBy } = details;
    const isPlugin = kind.includes(':');
    const plugin =
      details.plugin ?? (isPlugin ? plugins.find(({ id }) => id === kind)?.pluginName : undefined);
    const itsPlugin = plugin && text.byPlugin(isolate(plugin));
    const itsApp = details.app && text.byApp(isolate(details.app.name));
    const more = [
      why && <bdi>{why}</bdi>,
      details.byBrowser && text.byBrowser,
      (cause === 'merge' || because === 'merged') && text.byMerging,
      because === 'levels' && text.byLevels,
      cause === 'spam' && text.asSpam,
      cause === 'bounce' && (bounce ? sent.bounceReasons[bounce.reason] : text.noArrival),
      bulk && text.bulk(number(bulk)),
      broadcast && text.broadcast(names.format(broadcast.segments.map(isolate))),
      reason && text.reasons[reason],
      match && matchText(kind === 'contact.added', match),
      reportedBy && sent.reportedBy(isolate(reportedBy.titles?.[language] ?? reportedBy.title)),
    ];
    if (details.import) {
      const { id, name } = details.import;
      const file = <bdi>{name}</bdi>;
      const title = (
        <>
          {text.byImport}
          {id ? <TextLink to={`/contacts/import/${id}`}>{file}</TextLink> : file}
        </>
      );
      return { icon: FileArrowUpIcon, title, detail: stack(...more) };
    }
    if (details.campaign && !kind.startsWith('campaign.')) {
      const { id, name } = details.campaign;
      const campaign = <bdi>{name}</bdi>;
      return {
        icon: FlowArrowIcon,
        title: (
          <>
            {text.byCampaign}{' '}
            {id ? <TextLink to={`/campaigns/${id}`}>{campaign}</TextLink> : campaign}
          </>
        ),
        detail: stack(...more),
      };
    }
    if (details.by) {
      const { id, name } = details.by;
      const campaign = <bdi>{name}</bdi>;
      return {
        icon: FlowArrowIcon,
        title: (
          <>
            {text.byCampaign}{' '}
            {id ? <TextLink to={`/campaigns/${id}`}>{campaign}</TextLink> : campaign}
          </>
        ),
        detail: stack(...more),
      };
    }
    if (details.joined) {
      const { id, name } = details.joined;
      const segment = <bdi>{name}</bdi>;
      return {
        icon: UsersThreeIcon,
        title: (
          <>
            {text.byJoining} {id ? <TextLink to={`/segments/${id}`}>{segment}</TextLink> : segment}
          </>
        ),
        detail: stack(...more),
      };
    }
    if (details.began) {
      const { title, titles } = details.began;
      return {
        icon: PuzzlePieceIcon,
        title: <bdi>{titles[language] ?? title}</bdi>,
        detail: stack(...more),
      };
    }
    // A colleague exports, and not the form.
    if (details.form && kind !== 'contact.exported') {
      const { id, name, entry } = details.form;
      const isSent = kind === 'form.sent';
      const words = isSent ? text.entry : <bdi>{name}</bdi>;
      const link = id && entry && <TextLink to={`/forms/${id}/entries/${entry}`}>{words}</TextLink>;
      return {
        icon: ListChecksIcon,
        title: isSent ? (
          (link ?? text.byForm)
        ) : (
          <>
            {text.byForm} {link ?? words}
          </>
        ),
        detail: stack(itsApp, ...more),
      };
    }
    if (kind === 'email.bounced') {
      return { icon: EnvelopeSimpleIcon, title: text.byService, detail: stack(...more) };
    }
    if (['email.opened', 'email.clicked', 'email.spam'].includes(kind)) {
      return details.automatic
        ? { icon: RobotIcon, title: text.byProgram, detail: stack(...more) }
        : { icon: UserCircleIcon, title: text.byThemselves, detail: stack(...more) };
    }
    if (kind === 'visitor.recognized' && details.signedIn) {
      return { icon: SignInIcon, title: text.signedIn, detail: stack(...more) };
    }
    if (kind.startsWith('visitor.') && details.from) {
      const title = text.websiteLink(isolate(details.from));
      return { icon: GlobeIcon, title, detail: stack(...more) };
    }
    if (kind === 'visitor.agreed' || kind === 'visitor.withdrew') {
      return { icon: UserCircleIcon, title: text.byThemselves, detail: stack(...more) };
    }
    if (kind === 'visitor.visited') {
      const { source, utm = {}, email } = visit ?? {};
      if (email) {
        const title = text.emailLink(isolate(email.name));
        return { icon: EnvelopeSimpleIcon, title, detail: stack(...more) };
      }
      const campaign = utm.utm_campaign ?? utm.utm_source;
      const from = source && text.cameFrom(isolate(source));
      if (itsPlugin && !campaign) {
        return { icon: PuzzlePieceIcon, title: itsPlugin, detail: stack(from, ...more) };
      }
      if (campaign) {
        const title = text.campaignLink(isolate(campaign));
        return { icon: MegaphoneIcon, title, detail: stack(from, itsPlugin, ...more) };
      }
      return from
        ? { icon: GlobeIcon, title: from, detail: stack(...more) }
        : { icon: UserCircleIcon, title: text.byThemselves, detail: stack(...more) };
    }
    if (kind === 'visitor.recognized' && details.email) {
      const title = text.emailLink(isolate(details.email.name));
      return { icon: EnvelopeSimpleIcon, title, detail: stack(...more) };
    }
    if (kind === 'contact.added' && details.website) {
      const title = text.byVisiting(isolate(details.website));
      return { icon: GlobeIcon, title, detail: stack(...more) };
    }
    if (details.email && kind.startsWith('contact.')) {
      const name = isolate(details.email.name);
      // They did not use a link in it when Vocator did this by itself.
      const isByVocator = cause === 'bounce' || cause === 'spam';
      const title = isByVocator ? text.becauseOfEmail(name) : text.withEmail(name);
      return { icon: EnvelopeSimpleIcon, title, detail: stack(...more) };
    }
    if (userName) {
      return { person: userName, detail: stack(itsApp, itsPlugin, ...more) };
    }
    if (itsApp) {
      return { icon: WebhooksLogoIcon, title: itsApp, detail: stack(...more) };
    }
    if (itsPlugin) {
      return { icon: PuzzlePieceIcon, title: itsPlugin, detail: stack(...more) };
    }
    if (cause === 'rules') {
      const title = kind === 'segment.joined' ? text.fitsRules : text.leftRules;
      return { icon: FunnelSimpleIcon, title };
    }
    if (cause === 'user') {
      return { icon: UserCircleIcon, title: text.byHand };
    }
    // Without a name, the first thing that is known takes its place.
    const [first, ...others] = more.filter(Boolean);
    if (first) {
      return { icon: ArrowsMergeIcon, title: first, detail: stack(...others) };
    }
    return { icon: isPlugin ? PuzzlePieceIcon : QuestionIcon, title: text.unknown };
  };
}

/** The values that changed, with what they were. */
function useChanges(fields: ContactField[]) {
  const text = useWords(timelineWords);
  const contact = useWords(contactWords);
  const own = useWords(words);
  const main: Record<string, string> = {
    ...{ firstName: contact.firstName, lastName: contact.lastName, email: own.email },
    ...{ phone: contact.phone, externalId: contact.externalId },
  };
  const showMain = (name: string, value: string | null) =>
    value && (
      <bdi dir={name === 'firstName' || name === 'lastName' ? undefined : 'ltr'}>{value}</bdi>
    );

  const change = (name: string, [from, to]: readonly [ReactNode, ReactNode]) => ({
    name,
    now: to ?? <span className="font-normal text-text-muted">{text.empty}</span>,
    before: from === null ? text.wasEmpty : createElement(Fragment, null, ...text.was(from)),
  });
  const notKept = (name: string, value?: ReactNode) => ({
    ...{ name, now: value, before: text.notKept },
  });

  return ({ details }: ContactEvent) => {
    const custom = (name: string) => fields.find((field) => field.name === name);
    const show = (field: ContactField, value: unknown) =>
      value === null ? null : <ShownValue field={field} value={value as FieldValue} />;
    const { notKept: gone } = details;
    return [
      ...Object.entries(details.main ?? {}).map(([name, [from, to]]) =>
        change(main[name] ?? name, [showMain(name, from), showMain(name, to)]),
      ),
      ...Object.entries(details.fields ?? {}).map(([name, values]) => {
        const field = custom(name);
        if (!field || !values) {
          return { name: field?.title ?? text.deletedField, now: text.hiddenValue };
        }
        return change(field.title, [show(field, values[0]), show(field, values[1])]);
      }),
      ...(details.owner
        ? [
            change(text.owner, [
              details.owner[0] && <bdi>{details.owner[0]}</bdi>,
              details.owner[1] && <bdi>{details.owner[1]}</bdi>,
            ]),
          ]
        : []),
      ...Object.entries(gone?.main ?? {}).map(([name, value]) =>
        notKept(main[name] ?? name, showMain(name, value)),
      ),
      ...Object.entries(gone?.fields ?? {}).map(([name, value]) => {
        const field = custom(name);
        return notKept(field?.title ?? text.deletedField, field && show(field, value));
      }),
      ...(gone?.owner ? [notKept(text.owner, <bdi>{gone.owner}</bdi>)] : []),
    ];
  };
}

function Tags({ children }: { children: ReactNode }) {
  return <span className="flex flex-wrap gap-1.5 text-text">{children}</span>;
}

/** Each on a line of its own, or nothing at all when there are none. */
function stack(...lines: ReactNode[]) {
  const shown = lines.filter(Boolean);
  return shown.length ? (
    <span className="flex flex-col gap-1">
      {shown.map((line, index) => (
        // eslint-disable-next-line react/no-array-index-key -- The same one can be there twice, and it has no state.
        <span key={index}>{line}</span>
      ))}
    </span>
  ) : undefined;
}
