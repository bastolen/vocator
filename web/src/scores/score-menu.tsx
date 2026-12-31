import { DotsThreeIcon, TrashIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  DeleteDialog,
  Dialog,
  IconButton,
  List,
  ListItem,
  Menu,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import type { ScoreUse, ScoreUses } from '../../../server/src/score-uses.ts';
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

/** Says everything that uses it. While a segment or a live campaign has a rule about it, it stays. */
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
  const { number, locale } = useLanguage();
  const found = useApi<ScoreUses>(`/scores/${score.id}/use`);
  const { busy, run, problem } = useTask();
  if (!found.data) {
    return (
      <Dialog open onClose={onClose} title={own.deleteQuestion(title)}>
        <Content {...found} kind="text">
          {() => null}
        </Content>
      </Dialog>
    );
  }
  const { uses, hidden } = found.data;
  const usesOf = (how: ScoreUse['how']) => uses.filter((use) => use.how === how);
  const more = (how: ScoreUse['how']) =>
    hidden[how] ? [text.alsoHidden(hidden[how], number(hidden[how]))] : [];
  /** Their names in a sentence, or nothing when there are none. */
  const sayNames = (how: ScoreUse['how'], say: (names: string) => string) => {
    const names = [...usesOf(how).map(({ name }) => isolate(name)), ...more(how)];
    return (
      names.length > 0 && (
        <span className="mt-2 block">
          {say(new Intl.ListFormat(locale, { type: 'unit' }).format(names))}
        </span>
      )
    );
  };
  const others = (
    <>
      {sayNames('rule', text.deleteRules)}
      {sayNames('changes', text.deleteUses)}
      {usesOf('changes').some(({ type }) => type === 'campaign') && (
        <span className="mt-2 block">{text.deleteWaits}</span>
      )}
    </>
  );
  const keepers = usesOf('keeps');
  const [moreKeepers] = more('keeps');
  if (keepers.length || moreKeepers) {
    return (
      <Dialog
        open
        onClose={onClose}
        title={text.inUseTitle(title)}
        intro={keepers.length ? text.inUse : text.inUseHidden(moreKeepers ?? '')}
        actions={<Button onClick={onClose}>{own.close}</Button>}
      >
        {keepers.length > 0 && (
          <List>
            {keepers.map(({ type, id, name }) => (
              <ListItem
                key={`${type} ${id}`}
                title={name}
                detail={text.useTypes[type]}
                to={`/${type}s/${id}`}
              />
            ))}
          </List>
        )}
        <p>
          {keepers.length > 0 && moreKeepers && text.andMore(moreKeepers)}
          {others}
        </p>
      </Dialog>
    );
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
      {others}
    </DeleteDialog>
  );
}
