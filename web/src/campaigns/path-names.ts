import type { RandomSettings, SplitSettings } from '../../../server/src/campaign-content.ts';
import { campaignWords, type CampaignWords } from './words.ts';

/** What the paths are called. Without a name of its own, a path has one that says which one it is. */

const wordsOf = ({ language }: { language: string }): CampaignWords =>
  campaignWords[language as keyof typeof campaignWords] ?? campaignWords.en;

export function splitNames({ paths, elseName }: SplitSettings, at: { language: string }) {
  const text = wordsOf(at);
  const isQuestion = paths.length === 1;
  return [
    ...paths.map(
      ({ name }, index) => name?.trim() || (isQuestion ? text.yes : text.pathAt(String(index + 1))),
    ),
    elseName?.trim() || (isQuestion ? text.no : text.everyoneElse),
  ];
}

export const randomNames = ({ paths }: Pick<RandomSettings, 'paths'>, at: { language: string }) =>
  paths.map(({ name }, index) => name?.trim() || wordsOf(at).pathAt(String(index + 1)));
