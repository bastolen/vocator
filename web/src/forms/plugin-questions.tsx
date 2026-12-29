import { PuzzlePieceIcon } from '@phosphor-icons/react';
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
import type { Unchecked, FormQuestionScreen } from '@vocator/plugin-kit/screen';
import { useLanguage, useWords, type Icon } from '@vocator/ui-kit';

import type { FormBlock, PluginQuestion } from '../../../server/src/form-content.ts';
import type { Plugin } from '../app.tsx';
import { sure } from '../sure.ts';
import { useNewest } from '../use-newest.ts';
import type { PluginKind } from './blocks.ts';
import { formWords } from './words.ts';

/** A question of a plugin that is installed. */
interface Known extends Omit<PluginKind, 'settings'> {
  state: 'loading' | 'failed' | 'ready';
  icon: Icon;
  /** Whether this person can add it. */
  mayAdd: boolean;
  screen?: FormQuestionScreen<Unchecked>;
}

type Screens = Record<string, FormQuestionScreen<Unchecked>>;
const PluginQuestionsContext = createContext<{ questions: Known[]; load: () => void }>({
  questions: [],
  load: () => {},
});

/** Knows the questions of plugins. Their code only loads when someone opens a form. */
export function PluginQuestionsProvider({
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
    for (const { id, questions, error, screen } of now.current) {
      if (!questions.length || error || !screen || started.current.has(id)) {
        continue;
      }
      started.current.add(id);
      import(/* @vite-ignore */ screen).then(
        ({ formQuestions = {} }) => setScreens((all) => ({ ...all, [id]: formQuestions })),
        () => setScreens((all) => ({ ...all, [id]: 'failed' })),
      );
    }
  }, [now]);

  const known = useMemo(
    () => ({
      load,
      questions: plugins.flatMap(({ id, title: pluginName, questions, error }) =>
        // The server does not know the questions of a plugin that did not start.
        (error ? [] : questions).map(({ key, title, titles, permission, base }): Known => {
          const loaded = screens[id];
          const screen = loaded === 'failed' ? undefined : loaded?.[key];
          return {
            ...{ plugin: id, question: key, kind: titles[language] ?? title, pluginName },
            ...{ base, screen },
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
    <PluginQuestionsContext value={known}>
      {styles.map(({ id, style }) => (
        <link key={id} rel="stylesheet" href={sure(style)} precedence="default" />
      ))}
      {children}
    </PluginQuestionsContext>
  );
}

type Key = Pick<PluginQuestion, 'plugin' | 'question'>;
const isSame = (one: Key, other: Key) =>
  one.plugin === other.plugin && one.question === other.question;

export function usePluginQuestions() {
  const { questions, load } = useContext(PluginQuestionsContext);
  useEffect(load, [load, questions]);
  return {
    find: (block: Key) => questions.find((known) => isSame(known, block)),
    /** What someone can add now. */
    kinds: questions.flatMap(({ mayAdd, screen, state: _, icon: _icon, ...kind }): PluginKind[] =>
      mayAdd && screen ? [{ ...kind, settings: structuredClone(screen.start) }] : [],
    ),
    iconOf: (kind: Key) => questions.find((known) => isSame(known, kind))?.icon ?? PuzzlePieceIcon,
  };
}

/** Gives the name of the kind of a block, also when its plugin is gone. */
export function useNameOfKind() {
  const text = useWords(formWords);
  const { questions } = useContext(PluginQuestionsContext);
  return (block: FormBlock) =>
    block.type === 'plugin'
      ? (questions.find((known) => isSame(known, block))?.kind ?? (block.kind || block.question))
      : text.kinds[block.type];
}
