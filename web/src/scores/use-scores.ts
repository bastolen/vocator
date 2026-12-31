import { useCallback } from 'react';

import { useLanguage } from '@vocator/ui-kit';

/** From low to high. The lowest one has no limit. */
export interface Level {
  id: string;
  title: string;
  least: number | null;
}

export interface Score {
  id: string;
  /** For other systems, such as `donor`. */
  name: string;
  title: string;
  description: string;
  createdAt: string;
  levels: Level[];
}

/** The level that someone has with these points. */
export const levelOf = (levels: Level[], points: number) =>
  levels.findLast(({ least }) => least === null || least <= points);

/** What Vocator calls the first score, and the levels of every new one. */
const dutch: Record<string, string> = {
  ...{ Engagement: 'Betrokkenheid', Low: 'Laag', Medium: 'Gemiddeld', High: 'Hoog' },
};

/** Shows the names that Vocator gave itself in the language of whoever looks. */
export function useShownTitle() {
  const { language } = useLanguage();
  return useCallback((title: string) => (language === 'nl' && dutch[title]) || title, [language]);
}

/** Keeps a name from mixing up the direction of the sentence around it, as `<bdi>` does. */
export const isolate = (name: string) => `\u2068${name}\u2069`;
