import {
  ArrowClockwiseIcon,
  DotsThreeIcon,
  SkipForwardIcon,
  XCircleIcon,
} from '@phosphor-icons/react';
import { useState } from 'react';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  Dialog,
  Empty,
  Glyph,
  IconButton,
  List,
  ListItem,
  Menu,
  Notice,
  TextLink,
  toast,
  useLanguage,
  useWords,
  type MenuItem,
} from '@vocator/ui-kit';

import type { CampaignStep } from '../../../server/src/campaign-content.ts';
import type { FailedStep } from '../../../server/src/campaign-failures.ts';
import { sentWords } from '../contacts/sent-words.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { useCampaign } from './context.ts';
import { moment } from './live.tsx';
import { describe, useStepKinds } from './steps.tsx';
import { saySystemProblem, systemWords } from './system-words.ts';
import { campaignWords } from './words.ts';

type What = 'again' | 'skip' | 'end';
type Which = { run: string } | { version: number; step: string };
/** As the browser gets it. */
type Failed = Omit<FailedStep, 'people'> & {
  people: (Omit<FailedStep['people'][number], 'failedAt'> & { failedAt: string | null })[];
};

/** Every step that did not work, and who stays there. Someone can solve it for one person or for all. */
export function FailedRuns({
  id,
  onClose,
  onDone,
}: {
  id: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const text = useWords(campaignWords);
  const own = useWords(words);
  const sent = useWords(sentWords);
  const { number, date } = useLanguage();
  const { tools } = useCampaign();
  const kinds = useStepKinds();
  const { may } = useUser();
  const mayRun = may('campaigns.run');
  const failed = useApi<Failed[]>(`/campaigns/${id}/failed`);
  const system = useWords(systemWords);
  const { busy, run, problem } = useTask();
  /** What someone wants to end. That cannot be undone, so it asks first. */
  const [ending, setEnding] = useState<{ which: Which; runs: number }>();

  const solve = (what: What, which: Which) =>
    run(async () => {
      const json = { what, which };
      const { runs } = await api<{ runs: number }>(`/campaigns/${id}/failed`, { json });
      toast({ title: text.solved[what](runs, number(runs)) });
      failed.reload();
      onDone();
    });
  const items = (which: Which): MenuItem[] => [
    { label: text.again, icon: ArrowClockwiseIcon, onSelect: () => solve('again', which) },
    { label: text.skip, icon: SkipForwardIcon, onSelect: () => solve('skip', which) },
    'divider',
    {
      label: text.endRun,
      icon: XCircleIcon,
      danger: true,
      onSelect: () => setEnding({ which, runs: 1 }),
    },
  ];
  const why = (problem: string | null) =>
    problem &&
    (sent.problems[problem as keyof typeof sent.problems] ??
      saySystemProblem(problem, system) ??
      problem);

  if (ending) {
    const { which, runs } = ending;
    return (
      <Dialog
        open
        onClose={() => setEnding(undefined)}
        onSubmit={async () => {
          if (await solve('end', which)) {
            setEnding(undefined);
          }
        }}
        title={text.endFailed(runs, number(runs))}
        intro={text.endNow}
        actions={
          <>
            <Button type="button" kind="second" onClick={() => setEnding(undefined)}>
              {own.cancel}
            </Button>
            <Button kind="danger" busy={busy}>
              {runs === 1 ? text.endRun : text.endRuns}
            </Button>
          </>
        }
      >
        {problem && <Notice tone="bad">{problem}</Notice>}
      </Dialog>
    );
  }
  return (
    <Dialog
      open
      width="wide"
      onClose={onClose}
      title={text.failedTitle}
      intro={text.failedText}
      actions={
        <Button type="button" kind="second" onClick={onClose}>
          {own.close}
        </Button>
      }
    >
      {problem && <Notice tone="bad">{problem}</Notice>}
      <Content {...failed} empty={<Empty title={text.noFailed}>{text.noFailedText}</Empty>}>
        {(steps) => (
          <div className="flex flex-col gap-7">
            {steps.map(({ version, step, runs, people }) => {
              const { icon, title } = describe(step as CampaignStep, kinds, tools, text.email);
              const all = { version, step: step.id };
              return (
                <section key={`${version} ${step.id}`} aria-label={title}>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <Glyph icon={icon} size={20} className="shrink-0 text-link" />
                    <div className="min-w-0 grow">
                      <h3 className="font-semibold wrap-anywhere">
                        <bdi>{title}</bdi>
                      </h3>
                      <p className="text-small text-text-muted">
                        {text.stays(runs, number(runs))}. {text.version(number(version))}
                      </p>
                    </div>
                    {mayRun && (
                      <span className="flex flex-wrap gap-2 max-sm:w-full">
                        <Button
                          size="small"
                          kind="second"
                          disabled={busy}
                          onClick={() => solve('again', all)}
                        >
                          {text.allAgain}
                        </Button>
                        <Button
                          size="small"
                          kind="second"
                          disabled={busy}
                          onClick={() => solve('skip', all)}
                        >
                          {text.allSkip}
                        </Button>
                        <Button
                          size="small"
                          kind="second"
                          disabled={busy}
                          onClick={() => setEnding({ which: all, runs })}
                        >
                          {text.allEnd}
                        </Button>
                      </span>
                    )}
                  </div>
                  <List>
                    {people.map(({ run, contact, entry, problem, failedAt }) => (
                      <ListItem
                        key={run}
                        title={
                          contact ? (
                            <TextLink to={`/contacts/${contact.id}`}>
                              <bdi>{contact.name}</bdi>
                            </TextLink>
                          ) : entry ? (
                            may('entries.view') ? (
                              <TextLink to={`/forms/${entry.form}/entries/${entry.id}`}>
                                {text.spamEntry}
                              </TextLink>
                            ) : (
                              text.spamEntry
                            )
                          ) : (
                            text.hiddenPerson
                          )
                        }
                        detail={[why(problem), failedAt && date(failedAt, moment)]
                          .filter(Boolean)
                          .join(' ')}
                        after={
                          mayRun && (
                            <Menu
                              align="end"
                              items={items({ run })}
                              trigger={(open) => (
                                <IconButton
                                  {...open}
                                  icon={DotsThreeIcon}
                                  label={own.moreFor(
                                    contact?.name ?? (entry ? text.spamEntry : text.hiddenPerson),
                                  )}
                                />
                              )}
                            />
                          )
                        }
                      />
                    ))}
                  </List>
                  {runs > people.length && (
                    <p className="mt-2 text-small text-text-muted">
                      {text.andMore(number(runs - people.length))}
                    </p>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </Content>
    </Dialog>
  );
}
