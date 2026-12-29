import type { CampaignStepProblem } from '@vocator/plugin-kit/server';

import { say } from './campaign-changes.ts';
import type {
  CampaignProblem,
  CampaignStep,
  SplitSettings,
  WaitSettings,
} from './campaign-content.ts';
import { allSteps } from './campaign-paths.ts';
import { allRules, comparing } from './rules.ts';

/** What does not work on the route of suspected spam, because an entry there has no contact. */
export const spamProblems = (steps: CampaignStep[]): CampaignProblem[] =>
  allSteps(steps).flatMap((step) =>
    needsContact(step).map(({ text, texts }) => ({
      ...{ at: step.id, problem: 'own' as const, detail: text },
      ...(texts && { details: texts }),
    })),
  );

function needsContact({ type, when, settings }: CampaignStep): CampaignStepProblem[] {
  const time = type === 'wait' ? (settings as WaitSettings) : when;
  if (time && 'field' in time && time.field.startsWith('contact:')) {
    return [
      say(
        'Suspected spam has no contact. Choose a date of the form.',
        'Vermoedelijke spam heeft geen contact. Kies een datum van het formulier.',
      ),
    ];
  }
  if (type === 'split') {
    const rules = (settings as unknown as SplitSettings).paths.flatMap(({ rules }) =>
      allRules(rules),
    );
    // A comparison is with a field of the contact.
    if (rules.some(({ on, is }) => !on.startsWith('entry:') || comparing.includes(is))) {
      return [
        say(
          'Suspected spam has no contact. Only use the answers of the form in the rules.',
          'Vermoedelijke spam heeft geen contact. Gebruik alleen de antwoorden van het formulier in de regels.',
        ),
      ];
    }
  }
  if (type === 'colleague' && settings.to === 'owner') {
    return [
      say(
        'Suspected spam has no contact, so also no owner. Choose who gets the email.',
        'Vermoedelijke spam heeft geen contact, dus ook geen eigenaar. Kies wie de e-mail krijgt.',
      ),
    ];
  }
  return [];
}
