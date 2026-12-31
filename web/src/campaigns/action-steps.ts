import {
  ChartLineUpIcon,
  EnvelopeSimpleOpenIcon,
  PlugsConnectedIcon,
  FlowArrowIcon,
  FunnelSimpleIcon,
  NoteIcon,
  PencilSimpleIcon,
  SignOutIcon,
  TagIcon,
  TrashIcon,
  UserCircleIcon,
  UserMinusIcon,
} from '@phosphor-icons/react';

import type { CampaignStepScreen, Unchecked } from '@vocator/plugin-kit/screen';
import type { TextPart } from '@vocator/ui-kit';

import type {
  CampaignStep,
  ColleagueSettings,
  FieldsSettings,
  NoteSettings,
  OtherSettings,
  OwnerSettings,
  ScoreSettings,
  SegmentSettings,
  SubscriptionSettings,
  SystemSettings,
  TagsSettings,
} from '../../../server/src/campaign-content.ts';
import { isFinished } from '../../../server/src/score-changes.ts';
import { actionWords as formWords } from '../forms/action-words.ts';
import { sayChanges } from '../scores/use-scores.ts';
import { sure } from '../sure.ts';
import {
  ChangeFields,
  ColleagueFields,
  DeleteFields,
  LeaveFields,
  NoteFields,
  OwnerFields,
  ScoreFields,
  SegmentFields,
  StartFields,
  SubscriptionFields,
  TagsFields,
} from './action-fields.tsx';
import { actionWords } from './action-words.ts';
import type { OwnTools } from './context.ts';
import { SystemFields } from './system-fields.tsx';

type Screen<Settings> = Omit<CampaignStepScreen<Settings>, 'title' | 'Settings'> & {
  title?: (settings: Settings, tools: OwnTools) => string | undefined;
  Settings: (props: Unchecked) => React.ReactNode;
};

const isolate = (name: string) => `\u2068${name}\u2069`;
const wordsIn = <Words>(words: { en: Words; nl: Words }, language: string) =>
  language === 'nl' ? words.nl : words.en;
const nameIn = (list: { id: string; name: string }[], id?: string) =>
  list.find((one) => one.id === id)?.name;
/** The first words of a text, with the names of what is filled in. */
const startOf = (parts: TextPart[], titleOf = (field: string) => field) =>
  sure(
    parts
      .map((part) => (part.type === 'text' ? part.text : `[${titleOf(part.field)}]`))
      .join('')
      .trim()
      .split('\n')[0],
  ).slice(0, 80);

const fields: Screen<FieldsSettings> = {
  icon: PencilSimpleIcon,
  start: { changes: [] },
  title({ changes }, { locale, names }) {
    const titles = changes.flatMap(({ field }) => (field ? [names[field] ?? field] : []));
    return new Intl.ListFormat(locale, { type: 'unit' }).format([...new Set(titles)]);
  },
  Settings: ChangeFields,
};

const tags: Screen<TagsSettings> = {
  icon: TagIcon,
  start: { add: [], remove: [] },
  title({ add, remove }, { language }) {
    const text = wordsIn(formWords, language);
    return [
      add.length && text.addTags(isolate(add.join(', '))),
      remove.length && text.removeTags(isolate(remove.join(', '))),
    ]
      .filter(Boolean)
      .join(' · ');
  },
  Settings: TagsFields,
};

const owner: Screen<OwnerSettings> = {
  icon: UserCircleIcon,
  start: { way: 'one', users: [] },
  title({ way, users }, { language, locale, users: known }) {
    const text = wordsIn(actionWords, language);
    if (way === 'none') {
      return text.noOwner;
    }
    const names = users.flatMap((id) => nameIn(known, id) ?? []);
    if (way === 'one' || names.length < 2) {
      return names[0];
    }
    return text.inTurn(new Intl.ListFormat(locale).format(names.map(isolate)));
  },
  Settings: OwnerFields,
};

const segment: Screen<SegmentSettings> = {
  icon: FunnelSimpleIcon,
  start: { way: 'in' },
  title({ way, segment }, { language, segments }) {
    const name = nameIn(segments, segment);
    const text = wordsIn(formWords, language);
    return name && (way === 'in' ? text.into : text.outOf)(isolate(name));
  },
  Settings: SegmentFields,
};

const score: Screen<ScoreSettings> = {
  icon: ChartLineUpIcon,
  start: { changes: [] },
  title: ({ changes }, { scores, ...said }) => sayChanges(changes, scores, said),
  Settings: ScoreFields,
};

const subscription: Screen<SubscriptionSettings> = {
  icon: UserMinusIcon,
  start: { way: 'unsubscribed' },
  title: ({ way }, { language }) => wordsIn(actionWords, language).subscriptions[way],
  Settings: SubscriptionFields,
};

const note: Screen<NoteSettings> = {
  icon: NoteIcon,
  start: { text: [] },
  title: ({ text }, { fields, names }) =>
    startOf(
      text,
      (id) =>
        fields.find((field) => field.id === id)?.title ?? names[id.replace('contact:', '')] ?? id,
    ),
  Settings: NoteFields,
};

const colleague = (language: 'en' | 'nl'): Screen<ColleagueSettings> => ({
  icon: EnvelopeSimpleOpenIcon,
  start: { to: 'user', text: [], language },
  title({ to, user, address }, { language, users }) {
    if (to === 'owner') {
      return wordsIn(actionWords, language).tos.owner;
    }
    return to === 'user' ? nameIn(users, user) : address;
  },
  Settings: ColleagueFields,
});

const system: Screen<SystemSettings> = {
  icon: PlugsConnectedIcon,
  start: { method: 'POST', address: [], headers: [], format: 'json', content: [] },
  title: ({ address }) =>
    // A long name goes on the next line after a dot.
    startOf(address)
      .match(/^https?:\/\/([^/?#]+)/i)?.[1]
      ?.replaceAll('.', '.\u200b'),
  Settings: SystemFields,
};

const otherName = ({ campaign }: OtherSettings, { language, campaigns }: OwnTools) =>
  campaign && (nameIn(campaigns, campaign) ?? wordsIn(actionWords, language).goneCampaign);

const start: Screen<OtherSettings> = {
  icon: FlowArrowIcon,
  start: { other: true },
  title: (settings, tools) =>
    settings.other ? otherName(settings, tools) : wordsIn(actionWords, tools.language).again,
  Settings: StartFields,
};

export const deletes: Screen<object> = { icon: TrashIcon, start: {}, Settings: DeleteFields };

export const leave: Screen<OtherSettings> = {
  icon: SignOutIcon,
  start: {},
  look: 'tile',
  title: (settings, tools) => (settings.other ? otherName(settings, tools) : undefined),
  Settings: LeaveFields,
};

/** The steps that change a contact, tell someone or start a campaign, with what they need. */
export const actionSteps = (language: string) =>
  [
    ['colleague', colleague(language === 'nl' ? 'nl' : 'en')],
    ['system', system],
    ['fields', fields, 'contacts.edit'],
    ['tags', tags, 'contacts.edit'],
    ['owner', owner, 'contacts.edit'],
    ['segment', segment, 'segments.edit'],
    ['score', score, 'contacts.edit'],
    ['subscription', subscription, 'contacts.edit'],
    ['note', note, 'contacts.edit'],
    ['start', start],
    ['delete', deletes],
  ] as const satisfies [keyof typeof actionWords.en.kinds, Screen<Unchecked>, string?][];

export const isAction = (type: string) => type === 'leave' || type in actionWords.en.kinds;

/**
 * Whether everything was chosen. What is wrong after that is something that is gone or that does not
 * add up, so it shows right away.
 */
export function isChosen({ type, settings }: Pick<CampaignStep, 'type' | 'settings'>) {
  switch (type) {
    case 'fields':
      return (
        (settings as unknown as FieldsSettings).changes.every(
          (change) =>
            change.field &&
            (change.how !== 'set' || (change.value !== null && change.value !== '')) &&
            (change.how !== 'text' || startOf(change.text)) &&
            (change.how !== 'copy' || change.from),
        ) && (settings as unknown as FieldsSettings).changes.length > 0
      );
    case 'owner':
      return (settings as unknown as OwnerSettings).users.length > 0;
    case 'score':
      return isFinished((settings as unknown as ScoreSettings).changes);
    case 'segment':
      return Boolean(settings.segment);
    case 'colleague':
      return Boolean((settings.user || settings.address) && startOf(settings.text as TextPart[]));
    case 'system':
      return Boolean(
        startOf(settings.address as TextPart[]) &&
        (settings.method === 'GET' || startOf(settings.content as TextPart[])),
      );
    case 'start':
    case 'leave':
      return Boolean(settings.campaign);
    default:
      return false;
  }
}
