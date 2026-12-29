import { useId, useRef, useState } from 'react';

import { useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  ChoiceField,
  Content,
  Popover,
  Stack,
  TextLink,
  TipText,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { useNameOf } from '../contacts/use-contacts.ts';
import { sure } from '../sure.ts';
import { useWhen } from '../when.ts';
import { useByHand } from './by-hand.tsx';
import type { SegmentRow, Someone } from './use-segments.ts';
import { segmentWords } from './words.ts';

interface Membership {
  id: string;
  name: string;
  joinedAt: string | null;
  /** What someone chose by hand, if anything. */
  included: boolean | null;
  chosenAt: string | null;
  /** Nobody when that person is gone. */
  chosenBy: string | null;
  /** The app that did it with the API. */
  chosenByApp: string | null;
}

/** How many segments show before someone asks for all of them. */
const atFirst = 12;

/** On the page of a contact: the segments with this person, and those that someone took them out of. */
export function ContactSegments({
  contact,
  onChanged,
}: {
  contact: Someone;
  /** The timeline of the contact says it too. */
  onChanged: () => void;
}) {
  const text = useWords(segmentWords);
  const { number } = useLanguage();
  const name = useNameOf()(contact);
  const mayEdit = useUser().may('segments.edit');
  const its = useApi<Membership[]>(`/segments/of/${contact.id}`);
  const all = useApi<SegmentRow[]>('/segments').data ?? [];
  const list = useRef<HTMLDivElement>(null);
  function changed() {
    its.reload();
    onChanged();
  }
  function reload() {
    // The button that someone pressed goes away with its segment.
    list.current?.focus();
    changed();
  }
  const choose = useByHand(changed);
  const person = { id: contact.id, name };
  const others = all.filter(({ id, closed }) => !closed && !its.data?.some((one) => one.id === id));
  const [showsAll, setShowsAll] = useState(false);
  const parts = {
    in: its.data?.filter(({ joinedAt }) => joinedAt) ?? [],
    out: its.data?.filter(({ joinedAt }) => !joinedAt) ?? [],
  };
  const tag = (segment: Membership) => (
    <li key={segment.id} className="flex max-w-full">
      <SegmentTag {...{ segment, person, mayEdit }} onDone={reload} />
    </li>
  );
  return (
    <Stack>
      <Content {...its} kind="text" empty={<p className="text-text-muted">{text.noSegments}</p>}>
        {() => (
          <div ref={list} tabIndex={-1} className="flex flex-col items-start gap-3 outline-none">
            <ul className="flex max-w-full flex-wrap gap-1.5">
              {(showsAll ? parts.in : parts.in.slice(0, atFirst)).map(tag)}
            </ul>
            {parts.in.length > atFirst && (
              <Button
                kind="second"
                size="small"
                aria-expanded={showsAll}
                onClick={() => setShowsAll(!showsAll)}
              >
                {showsAll ? text.showFewer : text.showAll(number(parts.in.length))}
              </Button>
            )}
            {parts.out.length > 0 && (
              <>
                <h3 className="text-small text-text-muted">{text.removedByHand}</h3>
                <ul className="flex max-w-full flex-wrap gap-1.5">{parts.out.map(tag)}</ul>
              </>
            )}
          </div>
        )}
      </Content>
      {mayEdit && its.data && others.length > 0 && (
        <ChoiceField
          hideLabel
          label={text.addTo}
          placeholder={text.addTo}
          value=""
          options={others.map(({ id, name }) => ({ value: id, label: name }))}
          onChange={(id) => {
            const segment = others.find((one) => one.id === id);
            if (segment) {
              void choose({ segment, contact: person }, 'in');
            }
          }}
        />
      )}
    </Stack>
  );
}

/**
 * The name of a segment. Pointing at it says when and why someone is in it. Pressing it does too, for
 * who has no mouse, and has what someone can do.
 */
function SegmentTag({
  segment,
  person,
  mayEdit,
  onDone,
}: {
  segment: Membership;
  person: { id: string; name: string };
  mayEdit: boolean;
  onDone: () => void;
}) {
  const text = useWords(segmentWords);
  const when = useWhen();
  const choose = useByHand(onDone);
  const why = useId();
  const { name, joinedAt, included, chosenAt, chosenByApp } = segment;
  const chosenBy = chosenByApp ? text.byApp(chosenByApp) : segment.chosenBy;
  const moment = when.moment(sure(included === null ? joinedAt : chosenAt));
  const reason =
    included === null
      ? text.rulesAdded(moment)
      : (included ? text.handAdded : text.handRemoved)(chosenBy, moment);
  const act = (choice: 'in' | 'out' | null) => () =>
    void choose({ segment, contact: person }, choice);
  return (
    <Popover
      label={name}
      trigger={(open) => (
        <button
          type="button"
          {...open}
          aria-describedby={why}
          // What opens says the same as the tip, so the tip goes away then.
          className="group/tip relative inline-flex min-h-[26px] max-w-full items-center rounded-tag bg-surface-strong px-2 py-0.5 text-start text-[13px] font-medium hover:bg-quiet-pressed max-sm:min-h-9 max-sm:px-3 [&:has(+:popover-open)>[aria-hidden]]:hidden!"
        >
          <bdi className="wrap-anywhere">{name}</bdi>
          <TipText>{reason}</TipText>
          <span id={why} hidden>
            {reason}
          </span>
        </button>
      )}
    >
      <Stack gap="small">
        <strong className="wrap-anywhere">
          <bdi>{name}</bdi>
        </strong>
        <p className="text-text-muted">{reason}</p>
        <TextLink to={`/segments/${segment.id}`}>{text.toSegment}</TextLink>
        {mayEdit && (
          <div className="flex flex-wrap gap-2">
            <Button size="small" kind="second" onClick={act(joinedAt ? 'out' : 'in')}>
              {joinedAt ? text.remove : text.addAgain}
            </Button>
            {included !== null && (
              <Button size="small" kind="second" onClick={act(null)}>
                {text.followRules}
              </Button>
            )}
          </div>
        )}
      </Stack>
    </Popover>
  );
}
