import { useCallback } from 'react';

import { useLanguage } from '@vocator/ui-kit';

import type { ScoreChange } from '../../../server/src/score-changes.ts';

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
export const shownTitle = (title: string, language: string) =>
  (language === 'nl' && dutch[title]) || title;
export function useShownTitle() {
  const { language } = useLanguage();
  return useCallback((title: string) => shownTitle(title, language), [language]);
}

/** Such as "+5 Donor, -10 Engagement". A score without a name was deleted, or nobody chose one yet. */
export function sayChanges(
  changes: ScoreChange[],
  scores: { id: string; name: string }[],
  { language, locale }: { language: string; locale: string },
) {
  const said = changes.flatMap(({ score, way, points }) => {
    if (!score && !points) {
      return [];
    }
    const name = scores.find(({ id }) => id === score)?.name;
    const signed = way === 'add' ? points : -points;
    return [withSign(signed, locale), name && isolate(shownTitle(name, language))]
      .filter(Boolean)
      .join(' ');
  });
  return new Intl.ListFormat(locale, { type: 'unit' }).format(said);
}

/** Such as "+5". The sign also stays in front in a language from right to left. */
export const withSign = (points: number, locale: string) =>
  `\u2066${points.toLocaleString(locale, { signDisplay: 'exceptZero' })}\u2069`;

/** Keeps a name from mixing up the direction of the sentence around it, as `<bdi>` does. */
export const isolate = (name: string) => `\u2068${name}\u2069`;
