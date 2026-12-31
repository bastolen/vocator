import {
  ClockIcon,
  CursorClickIcon,
  EnvelopeSimpleIcon,
  GitBranchIcon,
  HourglassIcon,
  PuzzlePieceIcon,
  ShuffleIcon,
} from '@phosphor-icons/react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { useUser } from '@vocator/plugin-kit/screen';
import type { Unchecked, CampaignStepScreen } from '@vocator/plugin-kit/screen';
import { useLanguage, useWords, type Icon } from '@vocator/ui-kit';

import {
  elsePath,
  happenedPath,
  type CampaignStep,
  type EmailSettings,
  type RandomSettings,
  type ResponseSettings,
  type SplitSettings,
  type UntilSettings,
  type WaitSettings,
} from '../../../server/src/campaign-content.ts';
import type { Plugin } from '../app.tsx';
import { sure } from '../sure.ts';
import { useNewest } from '../use-newest.ts';
import { actionSteps, leave } from './action-steps.ts';
import { actionWords } from './action-words.ts';
import type { OwnTools } from './context.ts';
import { EmailFields } from './email-fields.tsx';
import { RandomFields, SplitFields } from './path-fields.tsx';
import { randomNames, splitNames } from './path-names.ts';
import { WaitFields } from './time-fields.tsx';
import { sayWait } from './timing.ts';
import { ResponseFields, UntilFields } from './wait-fields.tsx';
import { emailOf, responseNames, sayUntil } from './wait-steps.ts';
import { waitWords } from './wait-words.ts';
import { campaignWords } from './words.ts';

/** A kind of step that someone can add. Those of Vocator work in the same way as those of plugins. */
export interface StepKind {
  /** As in the campaign, such as `email` or `hello:greet`. */
  type: string;
  title: string;
  icon: Icon;
  pluginName?: string;
  state: 'loading' | 'failed' | 'ready';
  /** Whether this person can add it. */
  mayAdd: boolean;
  screen?: CampaignStepScreen<Unchecked>;
}

const email: CampaignStepScreen<EmailSettings> = {
  icon: EnvelopeSimpleIcon,
  start: {},
  title: ({ email: id }, { emails }) => emails.find((email) => email.id === id)?.name,
  Settings: EmailFields,
};

const wait: CampaignStepScreen<WaitSettings> = {
  icon: ClockIcon,
  start: { for: 'period', amount: 1, unit: 'days' },
  look: 'tile',
  title: (settings, { fields, ...language }) => sayWait(language, settings, fields),
  Settings: WaitFields,
};

const split: CampaignStepScreen<SplitSettings> = {
  icon: GitBranchIcon,
  start: { paths: [{ id: 'first', rules: { match: 'all', rules: [] } }] },
  look: 'tile',
  paths(settings, tools) {
    const ids = [...settings.paths.map(({ id }) => id), elsePath];
    return splitNames(settings, tools).map((title, index) => ({ id: sure(ids[index]), title }));
  },
  Settings: SplitFields,
};

const random: CampaignStepScreen<RandomSettings> = {
  icon: ShuffleIcon,
  start: {
    paths: [
      { id: 'first', percent: 50 },
      { id: 'second', percent: 50 },
    ],
  },
  look: 'tile',
  paths(settings, tools) {
    const say = new Intl.NumberFormat(tools.locale, { style: 'percent' });
    return randomNames(settings, tools).map((title, index) => {
      const { id, percent } = sure(settings.paths[index]);
      return { id, title: `${title}, ${say.format(percent / 100)}` };
    });
  },
  Settings: RandomFields,
};

type Own<Settings> = Omit<CampaignStepScreen<Settings>, 'title' | 'paths' | 'Settings'> & {
  title: (settings: Settings, tools: OwnTools) => string | undefined;
  paths: (settings: Settings, tools: OwnTools) => { id: string; title: string }[];
  Settings: (props: Unchecked) => ReactNode;
};

const response: Own<ResponseSettings> = {
  icon: CursorClickIcon,
  start: { paths: [{ id: 'first', did: 'clicked' }] },
  title: emailOf,
  paths(settings, { language }) {
    const ids = [...settings.paths.map(({ id }) => id), elsePath];
    const { everyoneElse } = language === 'nl' ? campaignWords.nl : campaignWords.en;
    return responseNames(settings, language, everyoneElse).map((title, index) => ({
      ...{ id: sure(ids[index]), title },
    }));
  },
  Settings: ResponseFields,
};

const until: Own<UntilSettings> = {
  icon: HourglassIcon,
  start: { for: 'email', did: 'clicked', amount: 3, unit: 'days' },
  title: sayUntil,
  paths(_settings, { language }) {
    const { happened, late } = language === 'nl' ? waitWords.nl : waitWords.en;
    return [
      { id: happenedPath, title: happened },
      { id: elsePath, title: late },
    ];
  },
  Settings: UntilFields,
};

type Screens = Record<string, CampaignStepScreen<Unchecked>>;
const StepsContext = createContext<{ added: StepKind[]; load: () => void }>({
  added: [],
  load: () => {},
});

/** Knows the steps of plugins. Their code only loads when someone opens a campaign. */
export function CampaignStepsProvider({
  plugins,
  children,
}: {
  plugins: Plugin[];
  children: ReactNode;
}) {
  const { language } = useLanguage();
  const { may } = useUser();
  const [screens, setScreens] = useState<Record<string, Screens | 'failed'>>({});
  const started = useRef(new Set<string>());
  const now = useNewest(plugins);

  const load = useCallback(() => {
    for (const { id, campaignSteps, error, screen } of now.current) {
      if (!campaignSteps.length || error || !screen || started.current.has(id)) {
        continue;
      }
      started.current.add(id);
      import(/* @vite-ignore */ screen).then(
        ({ campaignSteps = {} }) => setScreens((all) => ({ ...all, [id]: campaignSteps })),
        () => setScreens((all) => ({ ...all, [id]: 'failed' })),
      );
    }
  }, [now]);

  const known = useMemo(
    () => ({
      load,
      added: plugins.flatMap(({ id, title: pluginName, campaignSteps, error }) =>
        // The server does not know the steps of a plugin that did not start.
        (error ? [] : campaignSteps).map(({ key, title, titles, permission }): StepKind => {
          const loaded = screens[id];
          const screen = loaded === 'failed' ? undefined : loaded?.[key];
          return {
            ...{ type: `${id}:${key}`, title: titles[language] ?? title, pluginName, screen },
            state: screen ? 'ready' : loaded ? 'failed' : 'loading',
            icon: (screen?.icon as Icon | undefined) ?? PuzzlePieceIcon,
            mayAdd: !permission || may(permission),
          };
        }),
      ),
    }),
    [plugins, screens, language, may, load],
  );
  const styles = plugins.filter(({ id, style }) => style && id in screens);
  return (
    <StepsContext value={known}>
      {styles.map(({ id, style }) => (
        <link key={id} rel="stylesheet" href={sure(style)} precedence="default" />
      ))}
      {children}
    </StepsContext>
  );
}

export function useStepKinds() {
  const text = useWords(campaignWords);
  const { kinds: titles } = useWords(actionWords);
  const { kinds: waits } = useWords(waitWords);
  const { language } = useLanguage();
  const { may } = useUser();
  const { added, load } = useContext(StepsContext);
  useEffect(load, [load, added]);
  return useMemo(() => {
    const own = { state: 'ready', mayAdd: true } as const;
    const kinds: StepKind[] = [
      { ...own, type: 'email', title: text.email, icon: EnvelopeSimpleIcon, screen: email },
      { ...own, type: 'wait', title: text.wait, icon: ClockIcon, screen: wait },
      {
        ...{ ...own, type: 'until', title: waits.until, icon: HourglassIcon },
        screen: until as CampaignStepScreen<Unchecked>,
      },
      { ...own, type: 'split', title: text.split, icon: GitBranchIcon, screen: split },
      {
        ...{ ...own, type: 'response', title: waits.response, icon: CursorClickIcon },
        screen: response as CampaignStepScreen<Unchecked>,
      },
      { ...own, type: 'random', title: text.random, icon: ShuffleIcon, screen: random },
      ...actionSteps(language).map(([type, screen, permission]) => ({
        ...{ ...own, type, title: titles[type], icon: screen.icon as Icon },
        ...{
          screen: screen as CampaignStepScreen<Unchecked>,
          mayAdd: (!permission || may(permission)) && (type !== 'score' || may('scores.view')),
        },
      })),
      {
        ...{ ...own, type: 'leave', title: text.leave, icon: leave.icon as Icon },
        screen: leave as CampaignStepScreen<Unchecked>,
      },
      ...added,
    ];
    return {
      /** What someone can add now. */
      choices: kinds.filter(({ mayAdd, screen }) => mayAdd && screen),
      find: (step: CampaignStep) => kinds.find(({ type }) => type === step.type),
    };
  }, [added, text, titles, waits, language, may]);
}
export type StepKinds = ReturnType<typeof useStepKinds>;

/** What a step is called and what it looks like, also when its plugin is gone. */
export function describe(
  step: CampaignStep,
  { find }: StepKinds,
  tools: OwnTools,
  chooseEmail: string,
) {
  const kind = find(step);
  const kindTitle = kind?.title ?? (step.kind || step.type);
  let own: string | undefined;
  try {
    own = kind?.screen?.title?.(step.settings, tools)?.trim() || undefined;
  } catch (error) {
    // A mistake in a plugin only costs its own title.
    console.error(error);
  }
  return {
    icon: kind?.icon ?? PuzzlePieceIcon,
    kind: kindTitle,
    title: step.name?.trim() || own || (step.type === 'email' ? chooseEmail : kindTitle),
    /** What it does, when its name does not say so. */
    detail: step.name?.trim() ? own : undefined,
    tile: kind?.screen?.look === 'tile',
  };
}

/** What the paths after a step are called, in the same order as in the step. */
export function pathTitles(
  { settings, paths = [], type }: CampaignStep,
  kinds: StepKinds,
  tools: OwnTools,
  pathAt: (place: string) => string,
) {
  let known: { id: string; title: string }[] = [];
  try {
    known = kinds.find({ type } as CampaignStep)?.screen?.paths?.(settings, tools) ?? [];
  } catch (error) {
    console.error(error);
  }
  return paths.map(
    ({ id }, index) => known.find((path) => path.id === id)?.title || pathAt(String(index + 1)),
  );
}
