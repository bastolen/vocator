import {
  BrowserIcon,
  EnvelopeSimpleIcon,
  FlowArrowIcon,
  FunnelSimpleIcon,
  ListChecksIcon,
} from '@phosphor-icons/react';

import type { AttentionIcon } from '@vocator/plugin-kit/server';
import { useLanguage, useWords, type Icon } from '@vocator/ui-kit';

import type { FoundItem } from '../../../server/src/category-kinds.ts';
import type { CoreKind } from '../../../server/src/category-links.ts';
import { pluginIcons } from '../plugin-icons.ts';
import { words } from '../words.ts';

export interface Item extends Omit<FoundItem, 'changedAt'> {
  changedAt?: string | null;
}

/** The items of one kind, as the server gives them. */
export interface Group {
  kind: string;
  /** Only for a kind that a plugin added. */
  plugin?: { title: string; titles: Record<string, string>; icon: AttentionIcon };
  items: Item[];
}

const icons: Record<CoreKind, Icon> = {
  ...{ campaigns: FlowArrowIcon, segments: FunnelSimpleIcon, emails: EnvelopeSimpleIcon },
  ...{ forms: ListChecksIcon, pages: BrowserIcon },
};
const isCore = (kind: string): kind is CoreKind => Object.hasOwn(icons, kind);

/** What people call a kind, and its icon. */
export function useKind() {
  const own = useWords(words);
  const { language } = useLanguage();
  return ({ kind, plugin }: Pick<Group, 'kind' | 'plugin'>): { title: string; icon?: Icon } =>
    isCore(kind)
      ? { title: own[kind], icon: icons[kind] }
      : plugin
        ? { title: plugin.titles[language] ?? plugin.title, icon: pluginIcons[plugin.icon] }
        : { title: kind };
}
