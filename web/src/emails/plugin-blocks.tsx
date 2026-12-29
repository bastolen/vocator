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
import type { Unchecked, EmailBlockScreen } from '@vocator/plugin-kit/screen';
import { useLanguage, useWords, type Icon } from '@vocator/ui-kit';

import type { Block, PluginBlock } from '../../../server/src/email-content.ts';
import type { Plugin } from '../app.tsx';
import { sure } from '../sure.ts';
import { useNewest } from '../use-newest.ts';
import { kindOf, type PluginKind } from './blocks.ts';
import { useInPage, usePageBlocks } from './in-page.ts';
import { emailWords } from './words.ts';

/** A block of a plugin that is installed. */
interface KnownBlock extends Omit<PluginKind, 'settings'> {
  state: 'loading' | 'failed' | 'ready';
  icon: Icon;
  on: ('email' | 'page')[];
  /** Whether this person can add it. */
  mayAdd: boolean;
  screen?: EmailBlockScreen<Unchecked>;
}

type Screens = Record<string, EmailBlockScreen<Unchecked>>;
interface Known {
  blocks: KnownBlock[];
  load: () => void;
}
const PluginBlocksContext = createContext<Known>({ blocks: [], load: () => {} });

/** Knows the blocks of plugins. Their code only loads when someone opens an editor. */
export function PluginBlocksProvider({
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
    for (const { id, blocks, error, screen } of now.current) {
      if (!blocks.length || error || !screen || started.current.has(id)) {
        continue;
      }
      started.current.add(id);
      import(/* @vite-ignore */ screen).then(
        ({ emailBlocks = {} }) => setScreens((all) => ({ ...all, [id]: emailBlocks })),
        () => setScreens((all) => ({ ...all, [id]: 'failed' })),
      );
    }
  }, [now]);

  const known = useMemo(
    () => ({
      load,
      blocks: plugins.flatMap(({ id, title: pluginName, blocks, error }) =>
        // The server does not know the blocks of a plugin that did not start.
        (error ? [] : blocks).map(({ key, title, titles, permission, on }): KnownBlock => {
          const loaded = screens[id];
          const screen = loaded === 'failed' ? undefined : loaded?.[key];
          return {
            ...{ plugin: id, block: key, name: titles[language] ?? title, pluginName, screen, on },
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
    <PluginBlocksContext value={known}>
      {styles.map(({ id, style }) => (
        <link key={id} rel="stylesheet" href={sure(style)} precedence="default" />
      ))}
      {children}
    </PluginBlocksContext>
  );
}

const isSame = (one: KnownBlock, { plugin, block }: Pick<PluginBlock, 'plugin' | 'block'>) =>
  one.plugin === plugin && one.block === block;

export function usePluginBlocks() {
  const inPage = useInPage();
  // A pattern can be for emails and for pages.
  const both = usePageBlocks() && !inPage;
  const isForHere = ({ on }: KnownBlock) => both || on.includes(inPage ? 'page' : 'email');
  const { blocks, load } = useContext(PluginBlocksContext);
  useEffect(load, [load, blocks]);
  return {
    find: (block: PluginBlock) => blocks.find((known) => isSame(known, block)),
    /** What someone can add now. */
    kinds: blocks.filter(isForHere).flatMap((known): PluginKind[] => {
      const { mayAdd, screen, plugin, block, name, pluginName } = known;
      if (!mayAdd || !screen) {
        return [];
      }
      return [{ plugin, block, name, pluginName, settings: structuredClone(screen.start) }];
    }),
    iconOf: (kind: Pick<PluginBlock, 'plugin' | 'block'>) =>
      blocks.find((known) => isSame(known, kind))?.icon ?? PuzzlePieceIcon,
  };
}

/** Gives the name of the kind of a block, also when its plugin is gone. */
export function useNameOfKind() {
  const text = useWords(emailWords);
  const { blocks } = useContext(PluginBlocksContext);
  return (block: Block) =>
    block.type === 'plugin'
      ? (blocks.find((known) => isSame(known, block))?.name ?? (block.name || block.block))
      : text.kinds[kindOf(block)];
}
