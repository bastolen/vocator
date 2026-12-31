import { DotsThreeIcon, TrashIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import { Content, DeleteDialog, Dialog, IconButton, Menu, toast, useWords } from '@vocator/ui-kit';

import { CampaignUses } from '../campaigns/uses.tsx';
import { InUse } from '../segments/in-use.tsx';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { isolate, useShownTitle, type Score } from './use-scores.ts';
import { scoreWords } from './words.ts';

/** Deletes a score, for whoever may do that. */
export function ScoreMenu({ score, onDeleted }: { score: Score; onDeleted: () => void }) {
  const text = useWords(scoreWords);
  const own = useWords(words);
  const mayEdit = useUser().may('scores.edit');
  const [asks, setAsks] = useState(false);
  const title = isolate(useShownTitle()(score.title));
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
      {asks && <Delete {...{ score, title, onDeleted }} onClose={() => setAsks(false)} />}
    </>
  );
}

/** Shows which segments have a rule about it. While there is one, it cannot be deleted. */
function Delete({
  score,
  title,
  onClose,
  onDeleted,
}: {
  score: Score;
  title: string;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const text = useWords(scoreWords);
  const own = useWords(words);
  const use = useApi<{ segments: { id: string; name: string }[]; total: number }>(
    `/scores/${score.id}/use`,
  );
  const { busy, run, problem } = useTask();
  if (!use.data) {
    return (
      <Dialog open onClose={onClose} title={own.deleteQuestion(title)}>
        <Content {...use} kind="text">
          {() => null}
        </Content>
      </Dialog>
    );
  }
  if (use.data.total) {
    return <InUse name={title} segments={use.data.segments} onClose={onClose} />;
  }
  return (
    <DeleteDialog
      open
      busy={busy}
      onClose={onClose}
      title={own.deleteQuestion(title)}
      deleteLabel={text.deleteScore}
      keepLabel={own.cancel}
      onDelete={async () => {
        if (!(await run(() => api(`/scores/${score.id}`, { method: 'DELETE' })))) {
          return;
        }
        toast({ title: own.deleted(title) });
        onClose();
        onDeleted();
      }}
    >
      {problem ? <span className="text-danger">{problem}</span> : text.deleteText}
      <CampaignUses type="score" id={score.name} />
    </DeleteDialog>
  );
}
