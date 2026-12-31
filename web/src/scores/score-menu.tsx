import { DotsThreeIcon, TrashIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import { DeleteDialog, IconButton, Menu, toast, useLanguage, useWords } from '@vocator/ui-kit';

import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import type { ScoreRules } from './use-rules.ts';
import { isolate, useShownTitle, type Score } from './use-scores.ts';
import { scoreWords } from './words.ts';

/** Deletes a score, for whoever may do that. */
export function ScoreMenu({ score, onDeleted }: { score: Score; onDeleted: () => void }) {
  const text = useWords(scoreWords);
  const own = useWords(words);
  const { number } = useLanguage();
  const mayEdit = useUser().may('scores.edit');
  const [asks, setAsks] = useState(false);
  const { busy, run, problem } = useTask();
  const title = isolate(useShownTitle()(score.title));
  const { data: rules } = useApi<ScoreRules>(asks ? `/scores/${score.id}/rules` : undefined);
  const uses = [
    ...(rules?.others ?? []).map(({ name }) => isolate(name)),
    ...(rules?.hidden ? [text.alsoHidden(rules.hidden, number(rules.hidden))] : []),
  ];
  if (!mayEdit) {
    return null;
  }
  return (
    <>
      <Menu
        align="end"
        items={[
          {
            ...{ label: text.deleteScore, icon: TrashIcon, danger: true },
            onSelect: () => setAsks(true),
          },
        ]}
        trigger={(open) => <IconButton {...open} icon={DotsThreeIcon} label={own.moreFor(title)} />}
      />
      {asks && (
        <DeleteDialog
          open
          busy={busy}
          onClose={() => setAsks(false)}
          title={own.deleteQuestion(title)}
          deleteLabel={text.deleteScore}
          keepLabel={own.cancel}
          onDelete={async () => {
            if (!(await run(() => api(`/scores/${score.id}`, { method: 'DELETE' })))) {
              return;
            }
            toast({ title: own.deleted(title) });
            setAsks(false);
            onDeleted();
          }}
        >
          {problem ? <span className="text-danger">{problem}</span> : text.deleteText}
          {uses.length > 0 && (
            <span className="mt-2 block">{text.deleteUses(uses.join(', '))}</span>
          )}
        </DeleteDialog>
      )}
    </>
  );
}
