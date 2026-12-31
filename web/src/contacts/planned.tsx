import {
  CalendarBlankIcon,
  DotsThreeIcon,
  FlowArrowIcon,
  MegaphoneIcon,
  SignOutIcon,
} from '@phosphor-icons/react';
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Link, useNavigate } from 'react-router';

import { api, useApi, useUser, type ContactPartProps } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  Dialog,
  IconButton,
  IconTile,
  Menu,
  Notice,
  Section,
  toast,
  useLanguage,
  useWords,
  type Icon,
} from '@vocator/ui-kit';

import type { PlannedBroadcast } from '../../../server/src/broadcast-planned.ts';
import type { CampaignStep } from '../../../server/src/campaign-content.ts';
import type { PlannedStep } from '../../../server/src/campaign-planned.ts';
import type { CampaignChoices } from '../../../server/src/campaigns.ts';
import type { PlannedByPlugin } from '../../../server/src/plugin-planned.ts';
import { useRunTools } from '../campaigns/run-steps.tsx';
import { describe, useStepKinds } from '../campaigns/steps.tsx';
import { useChoices } from '../campaigns/use-choices.ts';
import { campaignWords } from '../campaigns/words.ts';
import { pluginIcons } from '../plugin-icons.ts';
import { PartFrame, usePluginParts, type AddedPart } from '../plugin-parts.tsx';
import { useTask } from '../use-task.ts';
import { useWhen } from '../when.ts';
import { words } from '../words.ts';
import { plannedWords } from './planned-words.ts';

/** As the browser gets it. */
type InBrowser<Item> = Omit<Item, 'at' | 'failingSince'> & {
  at: string | null;
  failingSince?: string;
};
type ShownStep = InBrowser<PlannedStep>;
type ShownBroadcast = InBrowser<PlannedBroadcast>;
type ShownPlugin = InBrowser<PlannedByPlugin>;
type Shown = ShownStep | ShownBroadcast | ShownPlugin;

/** What is going to happen with a contact in campaigns, broadcasts and plugins. With nothing planned, it is not there. */
export function Planned({
  contact,
  forPlugin,
  name,
  onChanged,
}: {
  contact: { id: string };
  /** What the dialog of a plugin gets, without what is sensitive. */
  forPlugin: ContactPartProps;
  name: string;
  /** Gives a new `contact`, so the timeline is up to date too. */
  onChanged: () => void;
}) {
  const text = useWords(plannedWords);
  const planned = useApi<Shown[]>(`/contacts/${contact.id}/planned`);
  const { reload } = planned;
  // Someone can have added this person to a campaign.
  const before = useRef(contact);
  const { may } = useUser();
  const list = useRef<HTMLDivElement>(null);
  const [leaving, setLeaving] = useState<Campaign>();
  const choices = usePluginParts('planned.action');
  const [chosen, setChosen] = useState<Chosen>();
  const part = choices.find(({ id }) => id === chosen?.part);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (chosen) {
      wasOpen.current = true;
    } else if (wasOpen.current && document.activeElement === document.body) {
      // The menu went away with its line, so the keyboard goes on in the list, or on the page.
      wasOpen.current = false;
      (list.current ?? document.getElementById('content'))?.focus({ preventScroll: true });
    }
  }, [chosen, planned.data]);
  useEffect(() => {
    if (before.current !== contact) {
      before.current = contact;
      reload();
    }
  }, [contact, reload]);
  // It stays open when its line goes away, because the plugin decides when it is done.
  const dialog = chosen && part?.code && (
    <PartFrame part={part} retryOn={chosen}>
      <part.code.Dialog
        {...{ ...forPlugin, item: chosen.item }}
        onClose={() => setChosen(undefined)}
      />
    </PartFrame>
  );
  if (planned.state === 'loading' || planned.state === 'empty') {
    return dialog;
  }
  return (
    <>
      <Section title={text.planned}>
        <Content {...planned} kind="text">
          {(items) => (
            <div ref={list} tabIndex={-1} className="rounded-control outline-offset-4">
              <Items
                {...{ items, parts: choices, onChoose: setChosen }}
                onTakeOut={may('campaigns.run') ? setLeaving : undefined}
              />
              {leaving && (
                <TakeOut
                  {...{ contact, name, campaign: leaving }}
                  onClose={() => setLeaving(undefined)}
                  onDone={() => {
                    // Nothing behind the dialog can get the focus while it is open.
                    flushSync(() => setLeaving(undefined));
                    onChanged();
                    const isLast = items.every(
                      (item) => item.type === 'campaign' && item.campaign.id === leaving.id,
                    );
                    // The menu goes away with the item, and the list with its last item.
                    const next = isLast ? document.getElementById('content') : list.current;
                    next?.focus({ preventScroll: true });
                  }}
                />
              )}
            </div>
          )}
        </Content>
      </Section>
      {dialog}
    </>
  );
}

/** What someone chose in the menu of a line of a plugin. */
interface Chosen {
  part: string;
  item?: string;
}

type Campaign = ShownStep['campaign'];

/** Asks first, and then ends everything of this person in the campaign. */
function TakeOut({
  contact,
  name,
  campaign,
  onClose,
  onDone,
}: {
  contact: { id: string };
  name: string;
  campaign: Campaign;
  onClose: () => void;
  onDone: () => void;
}) {
  const text = useWords(plannedWords);
  const own = useWords(words);
  const { busy, run, problem } = useTask();
  const title = `\u2068${campaign.name}\u2069`;
  return (
    <Dialog
      open
      onClose={onClose}
      onSubmit={() =>
        run(async () => {
          const path = `/campaigns/${campaign.id}/people/${contact.id}`;
          const { wasIn } = await api<{ wasIn: boolean }>(path, { method: 'DELETE' });
          toast(
            wasIn
              ? { title: text.takenOut(name, title) }
              : { kind: 'info', title: text.wasOut(name, title) },
          );
          onDone();
        })
      }
      title={text.takeOutTitle(name, title)}
      intro={text.takeOutText}
      icon={SignOutIcon}
      tone="bad"
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button kind="danger" busy={busy}>
            {text.takeOut}
          </Button>
        </>
      }
    >
      <p className="text-small text-text-muted">{text.startAgain}</p>
      {problem && <Notice tone="bad">{problem}</Notice>}
    </Dialog>
  );
}

interface ItemsProps {
  items: Shown[];
  /** Not for who may not run campaigns. */
  onTakeOut?: (campaign: Campaign) => void;
  /** What plugins have for the menus of their lines. */
  parts: AddedPart<'planned.action'>[];
  onChoose: (chosen: Chosen) => void;
}

function Items(props: ItemsProps) {
  const [, setRound] = useState(0);
  // "In 5 minutes" changes while someone looks at it.
  useEffect(() => {
    const timer = setInterval(() => setRound((round) => round + 1), 30_000);
    return () => clearInterval(timer);
  }, []);
  // Whoever may only see emails cannot ask for these.
  return props.items.some(({ type }) => type === 'campaign') ? (
    <WithChoices {...props} />
  ) : (
    <Lines {...props} />
  );
}

/** The names of the steps come from what they are about. */
function WithChoices(props: ItemsProps) {
  const choices = useChoices();
  return (
    <Content {...choices} kind="text">
      {(choices) => <Lines {...{ ...props, choices }} />}
    </Content>
  );
}

function Lines({
  items,
  choices,
  onTakeOut,
  parts,
  onChoose,
}: ItemsProps & { choices?: CampaignChoices }) {
  return (
    <ol className="-mt-2 flex flex-col divide-y divide-line">
      {items.map((item) =>
        item.type === 'broadcast' ? (
          <Broadcast key={item.id} item={item} />
        ) : item.type === 'plugin' ? (
          <OfPlugin key={item.id} {...{ item, parts, onChoose }} />
        ) : (
          choices && <Step key={item.run} {...{ item, choices, onTakeOut }} />
        ),
      )}
    </ol>
  );
}

function Step({
  item,
  choices,
  onTakeOut,
}: Pick<ItemsProps, 'onTakeOut'> & { item: ShownStep; choices: CampaignChoices }) {
  const text = useWords(plannedWords);
  const own = useWords(campaignWords);
  const kinds = useStepKinds();
  const { campaign, version, about } = item;
  const step = item.step as CampaignStep | null;
  const { tools } = useRunTools(item, about ? [about as CampaignStep] : [], choices);
  const shown = step && describe(step, kinds, tools, own.email);
  const place = new URLSearchParams({ version: String(version), ...(step && { step: step.id }) });
  return (
    <Line
      item={item}
      to={`/campaigns/${campaign.id}?${place}`}
      icon={shown?.icon ?? FlowArrowIcon}
      title={shown?.title ?? campaign.name}
      open={{ label: text.toCampaign, icon: FlowArrowIcon }}
      more={
        onTakeOut && [
          'divider',
          {
            ...{ label: text.takeOut, icon: SignOutIcon, danger: true },
            onSelect: () => onTakeOut(campaign),
          },
        ]
      }
    >
      {shown ? (
        <>
          {shown.kind !== shown.title && `${shown.kind} · `}
          <bdi>{campaign.name}</bdi>
        </>
      ) : (
        text.stepHidden
      )}
    </Line>
  );
}

function Broadcast({ item }: { item: ShownBroadcast }) {
  const text = useWords(plannedWords);
  const { id, email, hasStarted } = item;
  const place = new URLSearchParams({ tab: 'send', broadcast: id });
  return (
    <Line
      item={item}
      to={`/emails/${email.id}?${place}`}
      icon={MegaphoneIcon}
      title={email.name}
      open={{ label: text.toBroadcast, icon: MegaphoneIcon }}
    >
      {[text.broadcast, !hasStarted && text.ifNothingChanges].filter(Boolean).join(' · ')}
    </Line>
  );
}

function OfPlugin({
  item,
  parts,
  onChoose,
}: Pick<ItemsProps, 'parts' | 'onChoose'> & { item: ShownPlugin }) {
  const { language } = useLanguage();
  const { title, titles, detail, details, action, actions, to } = item;
  // A plugin can be newer than this Vocator, with an icon that is not there yet.
  const icon = pluginIcons[item.icon] ?? CalendarBlankIcon;
  // Without the ones that this person may not use.
  const more = item.choices.flatMap((id) => parts.find((part) => part.id === id) ?? []);
  return (
    <Line
      {...{ item, to, icon }}
      title={titles?.[language] ?? title}
      open={{ label: actions?.[language] ?? action, icon }}
      more={[
        ...(more.length ? (['divider'] as const) : []),
        ...more.map(({ id, title, code }) => ({
          ...{ label: title, icon: code?.icon as Icon | undefined },
          ...{ danger: code?.danger, disabled: !code },
          onSelect: () => onChoose({ part: id, item: item.item }),
        })),
      ]}
    >
      <bdi>{details?.[language] ?? detail}</bdi>
    </Line>
  );
}

interface LineProps {
  item: Shown;
  to: string;
  icon: Icon;
  title: string;
  /** What the menu calls the same as a click on the line. */
  open: { label: string; icon: Icon };
  /** What else is in the menu. */
  more?: ComponentProps<typeof Menu>['items'];
  children: ReactNode;
}

function Line({ item, to, icon, title, open, more = [], children }: LineProps) {
  const text = useWords(plannedWords);
  const navigate = useNavigate();
  return (
    <li className="flex items-center gap-1">
      <Link
        to={to}
        className="-ms-3 flex min-h-[62px] min-w-0 grow items-center gap-3.5 rounded-lg px-3 py-2.5 text-text no-underline hover:bg-surface-tint"
      >
        <IconTile icon={icon} />
        <span className="min-w-0 grow wrap-anywhere">
          <span className="block font-semibold">
            <bdi>{title}</bdi>
          </span>
          <span className="block text-small text-text-muted">{children}</span>
        </span>
        <Time item={item} />
      </Link>
      <Menu
        align="end"
        items={[{ ...open, onSelect: () => void navigate(to) }, ...more]}
        trigger={(trigger) => (
          <IconButton
            {...trigger}
            icon={DotsThreeIcon}
            label={text.moreFor(`\u2068${title}\u2069`)}
          />
        )}
      />
    </li>
  );
}

const farAway = 300 * 24 * 60 * 60_000;
/** With the year when it is far away. */
const dayOf = (at: string): Intl.DateTimeFormatOptions => ({
  ...{ day: 'numeric', month: 'short' },
  ...(Math.abs(Date.parse(at) - Date.now()) > farAway && { year: 'numeric' }),
});

/** When it happens, or why nobody knows that. */
function Time({ item }: { item: Shown }) {
  const { state, at, paused, failingSince, type } = item;
  const timeHidden = item.type === 'campaign' && item.timeHidden;
  const text = useWords(plannedWords);
  const { date } = useLanguage();
  const { ahead } = useWhen();
  let first: string | undefined;
  let second: string | undefined;
  if (state === 'failed') {
    first = text.failed;
    second = failingSince && text.since(date(failingSince, dayOf(failingSince)));
  } else if (paused) {
    first = text.paused;
  } else if (state === 'hidden' || (type === 'plugin' && !at)) {
    return null;
  } else if (timeHidden || !at) {
    second = text.timeHidden;
  } else {
    first = ahead(at);
    // eslint-disable-next-line react-hooks/purity -- The list is drawn again as time goes by.
    const left = Date.parse(at) - Date.now();
    const when = date(at, { ...dayOf(at), hour: '2-digit', minute: '2-digit' });
    // What has just passed only says "Now".
    if (left > 30_000) {
      second =
        state === 'waiting'
          ? text.latest(when)
          : state === 'full'
            ? text.waitsUntil(when)
            : state === 'retry'
              ? text.again(when)
              : when;
    }
  }
  return (
    <span className="max-w-[45%] shrink-0 text-end text-small">
      {first && (
        <span
          className={state === 'failed' ? 'block font-semibold text-danger' : 'block font-semibold'}
        >
          {first}
        </span>
      )}
      {second && <span className="block text-text-muted">{second}</span>}
      {state === 'failed' && paused && (
        <span className="block font-semibold">{text.campaignPaused}</span>
      )}
    </span>
  );
}
