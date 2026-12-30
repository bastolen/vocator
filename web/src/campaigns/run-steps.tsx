import { useMemo, type ReactNode } from 'react';

import { Glyph, useLanguage, useWords } from '@vocator/ui-kit';

import type { CampaignStep, SplitSettings } from '../../../server/src/campaign-content.ts';
import { eventFieldsOf, eventSubjects } from '../../../server/src/campaign-event-fields.ts';
import type { CampaignChoices } from '../../../server/src/campaigns.ts';
import type { RuleGroup } from '../../../server/src/rules.ts';
import { sentWords } from '../contacts/sent-words.ts';
import type { Run } from '../contacts/use-timeline.ts';
import { isAction } from './action-steps.ts';
import { actionWords } from './action-words.ts';
import { ownTools } from './context.ts';
import { useSayWho } from './path-fields.tsx';
import { describe, pathTitles, useStepKinds } from './steps.tsx';
import { useChoices } from './use-choices.ts';
import { isAboutOther } from './wait-steps.ts';
import { campaignWords, type CampaignWords } from './words.ts';

/** How a run is doing, or why it ended. */
export const runState = (
  { reason, failed, isAtEnd }: Pick<Run, 'reason' | 'failed' | 'isAtEnd'>,
  text: CampaignWords,
) =>
  reason
    ? text.runState[reason === 'failed' ? 'gaveUp' : reason]
    : failed
      ? text.runState.failed
      : isAtEnd
        ? text.staysAtEnd
        : text.runState.now;

/** What a run of a campaign did for one contact, the first step first. */
export function RunSteps({ run }: { run: Run }) {
  const text = useWords(campaignWords);
  const { data } = useChoices();
  const isEarly = run.exit !== undefined || run.exitHidden;
  return (
    <>
      {!run.steps.length ? (
        !isEarly && <span className="text-text-muted">{text.noSteps}</span>
      ) : // The names of the steps come from what they are about.
      data ? (
        <Steps run={run} choices={data} />
      ) : (
        <span className="block min-h-10" />
      )}
      {run.exitHidden && (
        <span className="block text-text-muted not-first:mt-3">{text.hiddenExit}</span>
      )}
      {run.exit && <Exit rules={run.exit} />}
    </>
  );
}

/** The rules that ended the run early. */
function Exit({ rules }: { rules: RuleGroup }) {
  const text = useWords(campaignWords);
  const { say } = useSayWho(noAnswers);
  return (
    <span className="block min-h-5 wrap-anywhere text-text-muted not-first:mt-3">
      {say && text.exitWhy(say(rules))}
    </span>
  );
}

/** Always the same list, so nothing is worked out again. */
const noAnswers: [] = [];

/** What the names of steps come from, for a run of someone. */
export function useRunTools(
  { form: id, names }: Pick<Run, 'form' | 'names'>,
  steps: CampaignStep[],
  choices: CampaignChoices,
) {
  const { language, locale } = useLanguage();
  const form = choices.forms.find((form) => form.id === id);
  // Always the same list, so nothing is worked out again.
  const sentData = useMemo(() => eventFieldsOf(names ?? [], { type: 'event' }), [names]);
  const tools = {
    ...{ language, locale, ...ownTools(choices, language, steps) },
    fields: [...(form?.fields ?? []), ...sentData, ...choices.contact],
  };
  return { form, sentData, tools };
}

function Steps({ run, choices }: { run: Run; choices: CampaignChoices }) {
  const text = useWords(campaignWords);
  const own = useWords(actionWords);
  const sent = useWords(sentWords);
  const { date } = useLanguage();
  const kinds = useStepKinds();
  const { form, sentData, tools } = useRunTools(
    run,
    run.steps.flatMap(({ step }) => (step ? [step as CampaignStep] : [])),
    choices,
  );
  const subjects = useMemo(() => eventSubjects(sentData), [sentData]);
  const { say } = useSayWho(run.names ? subjects : (form?.subjects ?? noAnswers));

  function taken(step: CampaignStep, path: string): string {
    const index = step.paths?.findIndex(({ id }) => id === path) ?? -1;
    const title = `\u2068${pathTitles(step, kinds, tools, text.pathAt)[index] ?? path}\u2069`;
    const { paths } = step.settings as unknown as SplitSettings;
    const rules = step.type === 'split' && paths.find(({ id }) => id === path)?.rules;
    return rules && say ? text.tookPathWhy(title, say(rules)) : text.tookPath(title);
  }

  return (
    <span role="list" className="flex flex-col gap-3">
      {run.steps.map(
        ({ at, step, path, hidden, status, problem, skipped, started, told }, index) => {
          const shown = step && describe(step as CampaignStep, kinds, tools, text.email);
          const lines: ReactNode[] = [
            // The name of an owner or a segment does not say what happened with it.
            shown &&
              (isAction(step.type) || isAboutOther(step.type)) &&
              shown.kind !== shown.title &&
              shown.kind,
            skipped && text.skippedStep,
            started && own.started[started],
            told && own.told[told],
            status && sent.states[status as keyof typeof sent.states],
            problem && sent.problems[problem as keyof typeof sent.problems],
            path !== undefined && step && taken(step as CampaignStep, path),
            hidden && text.hiddenPath,
          ];
          return (
            <span role="listitem" key={step?.id ?? index} className="flex items-start gap-2.5">
              {shown && <Glyph icon={shown.icon} size={18} className="mt-0.5 shrink-0 text-link" />}
              <span className="min-w-0 grow wrap-anywhere">
                <span className="font-semibold">
                  <bdi>{shown?.title ?? text.goneStep}</bdi>
                </span>
                {lines.filter(Boolean).map((line, index) => (
                  // eslint-disable-next-line react/no-array-index-key -- The same one can be there twice, and it has no state.
                  <span key={index} className="block text-text-muted">
                    {line}
                  </span>
                ))}
              </span>
              <span className="shrink-0 text-small text-text-muted">
                {date(at, { dateStyle: 'medium', timeStyle: 'short' })}
              </span>
            </span>
          );
        },
      )}
    </span>
  );
}
