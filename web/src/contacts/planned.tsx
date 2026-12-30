import { DotsThreeIcon, FlowArrowIcon, MegaphoneIcon } from '@phosphor-icons/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';

import { useApi } from '@vocator/plugin-kit/screen';
import {
  Content,
  IconButton,
  IconTile,
  Menu,
  Section,
  useLanguage,
  useWords,
  type Icon,
} from '@vocator/ui-kit';

import type { PlannedBroadcast } from '../../../server/src/broadcast-planned.ts';
import type { CampaignStep } from '../../../server/src/campaign-content.ts';
import type { PlannedStep } from '../../../server/src/campaign-planned.ts';
import type { CampaignChoices } from '../../../server/src/campaigns.ts';
import { useRunTools } from '../campaigns/run-steps.tsx';
import { describe, useStepKinds } from '../campaigns/steps.tsx';
import { useChoices } from '../campaigns/use-choices.ts';
import { campaignWords } from '../campaigns/words.ts';
import { useWhen } from '../when.ts';
import { plannedWords } from './planned-words.ts';

/** As the browser gets it. */
type InBrowser<Item> = Omit<Item, 'at' | 'failingSince'> & {
  at: string | null;
  failingSince?: string;
};
type ShownStep = InBrowser<PlannedStep>;
type ShownBroadcast = InBrowser<PlannedBroadcast>;
type Shown = ShownStep | ShownBroadcast;

/** What is going to happen with a contact in campaigns and broadcasts. With nothing planned, it is not there. */
export function Planned({ contact }: { contact: { id: string } }) {
  const text = useWords(plannedWords);
  const planned = useApi<Shown[]>(`/contacts/${contact.id}/planned`);
  const { reload } = planned;
  // Someone can have added this person to a campaign.
  const before = useRef(contact);
  useEffect(() => {
    if (before.current !== contact) {
      before.current = contact;
      reload();
    }
  }, [contact, reload]);
  if (planned.state === 'loading' || planned.state === 'empty') {
    return null;
  }
  return (
    <Section title={text.planned}>
      <Content {...planned} kind="text">
        {(items) => <Items items={items} />}
      </Content>
    </Section>
  );
}

function Items({ items }: { items: Shown[] }) {
  const [, setRound] = useState(0);
  // "In 5 minutes" changes while someone looks at it.
  useEffect(() => {
    const timer = setInterval(() => setRound((round) => round + 1), 30_000);
    return () => clearInterval(timer);
  }, []);
  // Whoever may only see emails cannot ask for these.
  return items.some(({ type }) => type === 'campaign') ? (
    <WithChoices items={items} />
  ) : (
    <Lines items={items} />
  );
}

/** The names of the steps come from what they are about. */
function WithChoices({ items }: { items: Shown[] }) {
  const choices = useChoices();
  return (
    <Content {...choices} kind="text">
      {(choices) => <Lines items={items} choices={choices} />}
    </Content>
  );
}

function Lines({ items, choices }: { items: Shown[]; choices?: CampaignChoices }) {
  return (
    <ol className="-mt-2 flex flex-col divide-y divide-line">
      {items.map((item) =>
        item.type === 'broadcast' ? (
          <Broadcast key={item.id} item={item} />
        ) : (
          choices && <Step key={item.run} item={item} choices={choices} />
        ),
      )}
    </ol>
  );
}

function Step({ item, choices }: { item: ShownStep; choices: CampaignChoices }) {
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

interface LineProps {
  item: Shown;
  to: string;
  icon: Icon;
  title: string;
  /** What the menu calls the same as a click on the line. */
  open: { label: string; icon: Icon };
  children: ReactNode;
}

function Line({ item, to, icon, title, open, children }: LineProps) {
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
        items={[{ ...open, onSelect: () => void navigate(to) }]}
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
  const { state, at, paused, failingSince } = item;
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
  } else if (state === 'hidden') {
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
