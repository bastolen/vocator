import {
  CalendarBlankIcon,
  CoinsIcon,
  EnvelopeSimpleIcon,
  FileCsvIcon,
  FileTextIcon,
  FlowArrowIcon,
  ListChecksIcon,
  KeyIcon,
  PlugsIcon,
  TerminalWindowIcon,
  UsersIcon,
  WarningIcon,
} from '@phosphor-icons/react';
import { useId, type ReactNode } from 'react';

import type { AttentionIcon, AttentionRow } from '@vocator/plugin-kit/server';
import {
  Avatar,
  Bars,
  Button,
  IconTile,
  List,
  ListItem,
  TextLink,
  Trend,
  useLanguage,
  useWords,
  type Icon,
} from '@vocator/ui-kit';

import type {
  DashboardActivity,
  DashboardCampaign,
  DashboardEntry,
  DashboardImport,
  DashboardSegment,
  DashboardViews,
} from '../../../server/src/dashboard-parts.ts';
import type { Attention } from '../../../server/src/dashboard.ts';
import { appOf, campaignOf, isolate, useSentence } from '../activity-sentence.ts';
import { useImportResult } from '../imports/use-imports.ts';
import { importWords } from '../imports/words.ts';
import { sure } from '../sure.ts';
import { usePhone } from '../use-phone.ts';
import { useWhen } from '../when.ts';
import { Part } from './part.tsx';
import { dashboardWords } from './words.ts';

/** What Vocator itself has on the dashboard, by the name that the server gives it. */
export const coreParts: Record<string, () => ReactNode> = {
  attention: AttentionPart,
  segments: SegmentsPart,
  campaigns: CampaignsPart,
  views: ViewsPart,
  imports: ImportsPart,
  'form-entries': EntriesPart,
  activity: ActivityPart,
};

function Nothing({ children }: { children: ReactNode }) {
  return <p className="text-text-muted">{children}</p>;
}

const icons: Record<AttentionIcon, Icon> = {
  ...{ command: TerminalWindowIcon, import: FileCsvIcon, file: FileTextIcon, people: UsersIcon },
  form: ListChecksIcon,
  ...{ email: EnvelopeSimpleIcon, key: KeyIcon, money: CoinsIcon, calendar: CalendarBlankIcon },
  ...{ connection: PlugsIcon, campaign: FlowArrowIcon, warning: WarningIcon },
};
const tones = { bad: 'bad', warning: 'wait', info: 'quiet' } as const;

/** A text with something filled in at each `{place}`. */
function Filled({ text, values = {} }: { text: string; values?: AttentionRow['values'] }) {
  const { number } = useLanguage();
  const when = useWhen();
  return text.split(/(\{\w+\})/).map((part, index) => {
    const value = /^\{\w+\}$/.test(part) ? values[part.slice(1, -1)] : undefined;
    if (value === undefined) {
      return part;
    }
    if (typeof value === 'number') {
      return number(value);
    }
    if (typeof value === 'string') {
      // eslint-disable-next-line react/no-array-index-key -- The same one can be there twice, and it has no state.
      return <bdi key={index}>{value}</bdi>;
    }
    if ('code' in value) {
      return (
        // eslint-disable-next-line react/no-array-index-key -- The same one can be there twice, and it has no state.
        <code key={index} dir="ltr" className="font-mono">
          {value.code}
        </code>
      );
    }
    return when.moment(String(value.at));
  });
}

function AttentionPart() {
  const id = useId();
  const text = useWords(dashboardWords);
  const { language, number } = useLanguage();
  const phone = usePhone();
  return (
    <Part<Attention> id="attention" title={text.attention}>
      {({ rows, more }) =>
        rows.length ? (
          <>
            <List>
              {rows.map(({ level, icon, values, to, ...row }, index) => {
                // A phone has no room for it, and the page behind the row says it too.
                const detail = phone ? undefined : (row.details?.[language] ?? row.detail);
                const action = row.actions?.[language] ?? row.action;
                return (
                  <ListItem
                    // eslint-disable-next-line react/no-array-index-key -- The same one can be there twice, and it has no state.
                    key={index}
                    before={<IconTile icon={icons[icon] ?? WarningIcon} tone={tones[level]} />}
                    title={
                      <span id={`${id}-${index}`}>
                        <Filled text={row.texts?.[language] ?? row.text} values={values} />
                      </span>
                    }
                    detail={detail && <Filled text={detail} values={values} />}
                    {...(phone
                      ? { to }
                      : {
                          after: (
                            <Button
                              kind="second"
                              size="small"
                              to={to}
                              aria-describedby={`${id}-${index}`}
                            >
                              {action}
                            </Button>
                          ),
                        })}
                  />
                );
              })}
            </List>
            {more > 0 && <Nothing>{text.more(number(more))}</Nothing>}
          </>
        ) : (
          <Nothing>{text.nothingNeeded}</Nothing>
        )
      }
    </Part>
  );
}

function SegmentsPart() {
  const text = useWords(dashboardWords);
  const { number, date } = useLanguage();

  /** How many more or fewer people than 30 days ago, or than on the first day of a newer segment. */
  function changeOf({ people, points }: DashboardSegment) {
    const first = points.find((point) => point.people !== null);
    if (!first) {
      return;
    }
    const change = number(people - sure(first.people), { signDisplay: 'exceptZero' });
    if (first === points[0]) {
      return text.inDays(change);
    }
    return text.since(change, date(first.day, { day: 'numeric', month: 'short' }));
  }

  return (
    <Part<DashboardSegment[]>
      id="segments"
      title={text.segments}
      link={{ to: '/segments', title: text.allSegments }}
    >
      {(segments) =>
        segments.length ? (
          <List>
            {segments.map((segment) => (
              <ListItem
                key={segment.id}
                title={
                  <TextLink alone to={`/segments/${segment.id}`} className="text-text">
                    {segment.name}
                  </TextLink>
                }
                detail={
                  segment.updatedAt
                    ? text.people(segment.people, number(segment.people))
                    : text.notUpdatedYet
                }
                after={
                  segment.updatedAt && (
                    <span className="flex items-center gap-4">
                      <span className="max-sm:sr-only">{changeOf(segment)}</span>
                      <Trend values={segment.points.flatMap(({ people }) => people ?? [])} />
                    </span>
                  )
                }
              />
            ))}
          </List>
        ) : (
          <Nothing>{text.noSegments}</Nothing>
        )
      }
    </Part>
  );
}

/** The views of websites and landing pages together. */
function ViewsPart() {
  const text = useWords(dashboardWords);
  const { number, date } = useLanguage();
  // At noon, so no time zone makes it the day before.
  const dayOf = (day: string) =>
    date(new Date(`${day}T12:00:00`), { day: 'numeric', month: 'long' });
  return (
    <Part<DashboardViews>
      id="views"
      title={text.views}
      link={{ to: '/pages', title: text.allPages }}
    >
      {({ days, pages }) => {
        const total = days.reduce((sum, { views }) => sum + views, 0);
        return total ? (
          <div className="flex flex-col gap-4">
            <Bars
              label={text.viewsChart(number(total))}
              bars={days.map(({ day, views }) => ({ label: dayOf(day), value: views }))}
            />
            <List>
              {pages.map(({ id, website, address, title, views }) => (
                <ListItem
                  key={id}
                  title={
                    website ? (
                      title || <span dir="ltr">{address}</span>
                    ) : (
                      <TextLink alone to={`/pages/${id}`} className="text-text">
                        {title}
                      </TextLink>
                    )
                  }
                  detail={website ? <span dir="ltr">{website + address}</span> : text.landingPage}
                  after={text.viewsOf(views, number(views))}
                />
              ))}
            </List>
          </div>
        ) : (
          <Nothing>{text.noViews}</Nothing>
        );
      }}
    </Part>
  );
}

function CampaignsPart() {
  const text = useWords(dashboardWords);
  const { number } = useLanguage();
  return (
    <Part<DashboardCampaign[]>
      id="campaigns"
      title={text.campaigns}
      link={{ to: '/campaigns', title: text.allCampaigns }}
    >
      {(campaigns) =>
        campaigns.length ? (
          <List>
            {campaigns.map(({ id, name, isPaused, runsNow, started }) => (
              <ListItem
                key={id}
                title={
                  <TextLink alone to={`/campaigns/${id}`} className="text-text">
                    <bdi>{name}</bdi>
                  </TextLink>
                }
                detail={[text.startedIn(number(started)), isPaused && text.campaignPaused]
                  .filter(Boolean)
                  .join(', ')}
                after={<span className="tabular-nums">{text.inProgress(number(runsNow))}</span>}
              />
            ))}
          </List>
        ) : (
          <Nothing>{text.noCampaigns}</Nothing>
        )
      }
    </Part>
  );
}

function ImportsPart() {
  const text = useWords(dashboardWords);
  const own = useWords(importWords);
  const when = useWhen();
  const resultOf = useImportResult();
  return (
    <Part<DashboardImport[]>
      id="imports"
      title={text.imports}
      link={{ to: '/contacts/import', title: text.allImports }}
    >
      {(imports) =>
        imports.length ? (
          <List>
            {imports.map((one) => (
              <ListItem
                key={one.id}
                title={
                  <TextLink
                    alone
                    to={`/contacts/import/${one.id}`}
                    className="wrap-anywhere text-text"
                  >
                    {one.name}
                  </TextLink>
                }
                detail={
                  <>
                    {own.by(when.moment(String(one.createdAt)), isolate(one.userName))}
                    <br className="sm:hidden" />
                    <span className="sm:hidden">{resultOf(one)}</span>
                  </>
                }
                after={<span className="max-sm:hidden">{resultOf(one)}</span>}
              />
            ))}
          </List>
        ) : (
          <Nothing>{text.noImports}</Nothing>
        )
      }
    </Part>
  );
}

function EntriesPart() {
  const text = useWords(dashboardWords);
  const when = useWhen();
  return (
    <Part<DashboardEntry[]>
      id="form-entries"
      title={text['form-entries']}
      link={{ to: '/forms', title: text.allForms }}
    >
      {(entries) =>
        entries.length ? (
          <List>
            {entries.map(({ id, at, form, contact }) => (
              <ListItem
                key={id}
                title={
                  <TextLink
                    alone
                    to={`/forms/${form.id}/entries/${id}`}
                    className="wrap-anywhere text-text"
                  >
                    <bdi>{form.name}</bdi>
                  </TextLink>
                }
                detail={contact ? text.sentBy(when.moment(at), isolate(contact)) : when.moment(at)}
              />
            ))}
          </List>
        ) : (
          <Nothing>{text.noEntries}</Nothing>
        )
      }
    </Part>
  );
}

function ActivityPart() {
  const text = useWords(dashboardWords);
  const when = useWhen();
  const sentenceOf = useSentence();

  /** The name stands out in the sentence, wherever the language puts it. */
  function lineOf(entry: DashboardActivity) {
    const sentence = sentenceOf(entry, entry.words);
    const by = entry.userName ?? appOf(entry) ?? campaignOf(entry);
    const name = by && isolate(by);
    const at = name ? sentence.indexOf(name) : -1;
    if (!name || at < 0) {
      return sentence;
    }
    return (
      <>
        {sentence.slice(0, at)}
        <b className="font-semibold">{name}</b>
        {sentence.slice(at + name.length)}
      </>
    );
  }

  return (
    <Part<DashboardActivity[]>
      id="activity"
      title={text.activity}
      link={{ to: '/settings/activity', title: text.allActivity }}
    >
      {(entries) =>
        entries.length ? (
          <List>
            {entries.map((entry) => (
              <ListItem
                key={entry.id}
                before={
                  entry.userName ? (
                    <Avatar name={entry.userName} size={38} />
                  ) : (
                    <IconTile
                      icon={
                        appOf(entry)
                          ? PlugsIcon
                          : campaignOf(entry)
                            ? FlowArrowIcon
                            : TerminalWindowIcon
                      }
                    />
                  )
                }
                title={<span className="font-normal wrap-anywhere">{lineOf(entry)}</span>}
                detail={when.moment(entry.at)}
              />
            ))}
          </List>
        ) : (
          <Nothing>{text.noActivity}</Nothing>
        )
      }
    </Part>
  );
}
