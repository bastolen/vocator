import { useLanguage, useWords } from '@vocator/ui-kit';

import type { CampaignProblem } from '../../../server/src/campaign-content.ts';
import { campaignWords } from './words.ts';

/** Says what is missing or wrong, in the language of the user. */
export function useSay() {
  const { problems } = useWords(campaignWords);
  const { language } = useLanguage();
  return ({ problem, detail, details }: CampaignProblem) => {
    const found = details?.[language] ?? detail ?? '';
    if (problem === 'own') {
      return found;
    }
    const words = problems[problem];
    return typeof words === 'string' ? words : words(`\u2068${found}\u2069`);
  };
}
