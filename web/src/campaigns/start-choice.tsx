import {
  PlugsConnectedIcon,
  PuzzlePieceIcon,
  TextboxIcon,
  UsersThreeIcon,
} from '@phosphor-icons/react';

import { ChoiceField, Radios, useLanguage, useWords, type Icon } from '@vocator/ui-kit';

import {
  kindOfStart,
  type CampaignField,
  type CampaignStart,
} from '../../../server/src/campaign-content.ts';
import { eventFieldsOf, eventSubjects } from '../../../server/src/campaign-event-fields.ts';
import type { CampaignChoices } from '../../../server/src/campaigns.ts';
import type { EntrySubject } from '../../../server/src/form-conditions.ts';
import { BrokenSegments } from '../segments/broken-segments.tsx';
import { segmentWords } from '../segments/words.ts';
import { sure } from '../sure.ts';
import { eventWords } from './event-words.ts';
import { campaignWords, type CampaignWords } from './words.ts';

type Kind = 'form' | 'segment' | 'event';

interface Look {
  icon: Icon;
  title: string;
  /** On the canvas, above the name. */
  short: string;
  /** The form or the segment, or the plugin. Nothing when it is not chosen or not there any more. */
  name?: string;
  choose: string;
}

/** Someone goes once through a campaign for a segment, unless someone switches that on. */
export const newStart = (type: Kind): CampaignStart =>
  type === 'segment' ? { type, once: true } : { type };

/** The form or the segment that it starts with. */
export const startId = (start: CampaignStart) =>
  start.type === 'segment' ? start.segment : start.type === 'form' ? start.form : undefined;

/** The start of a plugin, when that is there. */
const givenOf = (start: CampaignStart, choices?: CampaignChoices) =>
  start.type === 'plugin' ? choices?.starts.find(({ id }) => id === start.start) : undefined;

const inLanguage = (
  { title, titles }: { title: string; titles: Record<string, string> },
  language: string,
) => titles[language] ?? title;

/** How the start of a campaign looks. */
export function useStartLook(start: CampaignStart, choices: CampaignChoices): Look {
  const text = useWords(campaignWords);
  const event = useWords(eventWords);
  const { language } = useLanguage();
  if (start.type === 'event') {
    const { start: title, short, name } = event;
    return { icon: PlugsConnectedIcon, title, short, name, choose: name };
  }
  if (start.type === 'plugin') {
    const given = givenOf(start, choices);
    const title = given ? inLanguage(given, language) : text.pluginStart;
    const name = given && inLanguage(given.plugin, language);
    const choose = start.pluginName ?? sure(start.start.split(':')[0]);
    return {
      icon: PuzzlePieceIcon,
      title,
      short: name ?? choose,
      name: given && title,
      choose: title,
    };
  }
  const isSegment = start.type === 'segment';
  const all: { id: string; name: string }[] = isSegment ? choices.segments : choices.forms;
  const name = all.find(({ id }) => id === startId(start))?.name;
  return isSegment
    ? {
        ...{ icon: UsersThreeIcon, title: text.segmentStart, short: text.segmentJoined },
        ...{ name, choose: text.chooseSegment },
      }
    : {
        ...{ icon: TextboxIcon, title: text.formStart, short: text.formSent },
        ...{ name, choose: text.chooseForm },
      };
}

/** What the steps can use of the start, next to the contact. */
export function startFields(
  start: CampaignStart,
  choices: CampaignChoices,
  text: CampaignWords,
  language: string,
): CampaignField[] {
  if (start.type === 'segment') {
    return [
      { id: 'segment:name', title: text.segmentName, type: 'text' },
      { id: 'segment:joined', title: text.joinedOn, type: 'date-time' },
    ];
  }
  if (start.type === 'plugin') {
    return (givenOf(start, choices)?.fields ?? []).map((field) => ({
      ...{ id: field.id, type: field.type, title: inLanguage(field, language) },
    }));
  }
  if (start.type === 'event') {
    return eventFieldsOf(choices.event?.names ?? [], start);
  }
  return choices.forms.find(({ id }) => id === start.form)?.fields ?? [];
}

/** What the rules of a split can be about, next to the contact. */
export const startSubjects = (start: CampaignStart, choices: CampaignChoices): EntrySubject[] =>
  start.type === 'form'
    ? (choices.forms.find(({ id }) => id === start.form)?.subjects ?? [])
    : start.type === 'event'
      ? eventSubjects(eventFieldsOf(choices.event?.names ?? [], start))
      : (givenOf(start, choices)?.subjects ?? []);

interface Props {
  start: CampaignStart;
  onChange: (start: CampaignStart) => void;
  choices?: CampaignChoices;
  hint: string;
  /** What the field says while nothing is chosen, when that is fine too. */
  later?: string;
}

/** The form or the segment, for a campaign that has a kind of start already. */
export function StartWith({ start, onChange, choices, hint, later }: Props) {
  const text = useWords(campaignWords);
  const { number } = useLanguage();
  const { misses } = useWords(segmentWords);
  if (start.type !== 'segment' && start.type !== 'form') {
    return null;
  }
  const isSegment = start.type === 'segment';
  const options = isSegment
    ? (choices?.segments ?? []).map(({ id, name, people, broken }) => ({
        ...{ value: id, label: name },
        detail: [text.inSegment(people, number(people)), ...(broken ? [misses] : [])].join(', '),
      }))
    : (choices?.forms ?? []).map(({ id, name, published }) => ({
        ...{ value: id, label: name },
        ...(!published && { detail: text.formNotPublished }),
      }));
  const value = startId(start);
  return (
    <>
      <ChoiceField
        label={isSegment ? text.segment : text.form}
        hint={hint}
        placeholder={later ?? (isSegment ? text.chooseSegment : text.chooseForm)}
        options={options}
        // It can be deleted meanwhile.
        value={options.some((option) => option.value === value) ? sure(value) : ''}
        onChange={(id) =>
          onChange(
            start.type === 'segment'
              ? { ...start, segment: id || undefined }
              : { ...start, form: id || undefined },
          )
        }
      />
      {isSegment && <BrokenSegments segments={choices?.segments ?? []} chosen={[value]} />}
    </>
  );
}

/** For a new campaign and for a copy: first the way it starts, and then with what. */
export function StartChoice({ start, onChange, choices }: Omit<Props, 'hint' | 'later'>) {
  const text = useWords(campaignWords);
  const { language } = useLanguage();
  const event = useWords(eventWords);
  const isSegment = start.type === 'segment';
  const ofPlugins = choices?.starts ?? [];
  function choose(kind: string) {
    if (kind === kindOfStart(start)) {
      return;
    }
    const given = ofPlugins.find(({ id }) => id === kind);
    onChange(
      given
        ? { type: 'plugin', start: kind, pluginName: given.plugin.title }
        : newStart(kind as Kind),
    );
  }
  return (
    <>
      <Radios
        label={text.startsWith}
        options={[
          { value: 'form', label: text.formStart, detail: text.formStartText },
          { value: 'segment', label: text.segmentStart, detail: text.segmentStartText },
          { value: 'event', label: event.start, detail: event.startText },
          ...ofPlugins.map((given) => ({
            value: given.id,
            label: inLanguage(given, language),
            detail: text.fromPlugin(`\u2068${inLanguage(given.plugin, language)}\u2069`),
          })),
        ]}
        value={kindOfStart(start)}
        onChange={choose}
      />
      <StartWith
        // The two lists have nothing in common.
        key={start.type}
        {...{ start, onChange, choices }}
        hint={isSegment ? text.segmentStartHint : text.startHint}
        later={isSegment ? text.segmentLater : text.startLater}
      />
      {start.type === 'event' && <p className="text-small text-text-muted">{event.startHint}</p>}
    </>
  );
}
