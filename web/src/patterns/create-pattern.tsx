import { useState } from 'react';

import { api, useUser } from '@vocator/plugin-kit/screen';
import { Button, Dialog, Field, Switch, useWords } from '@vocator/ui-kit';

import { patternsIn, type Block } from '../../../server/src/email-content.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { CategoryField } from './category-field.tsx';
import type { Inside } from './use-patterns.ts';
import { patternWords } from './words.ts';

/** Asks how the pattern is called, and whether it stays the same everywhere. Without blocks, it starts empty. */
export function CreatePattern({
  blocks,
  inBlock = false,
  inSynced = false,
  onClose,
  onMade,
}: {
  blocks?: Block[];
  /** Whether they are in a group or a column, where no synced pattern can be. */
  inBlock?: boolean;
  /** Whether they are in a synced pattern, where no other one can be. */
  inSynced?: boolean;
  onClose: () => void;
  onMade: (pattern: Omit<Inside, 'blocks'>) => void;
}) {
  const text = useWords(patternWords);
  const own = useWords(words);
  const { may } = useUser();
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [synced, setSynced] = useState(false);
  const { busy, run, problem } = useTask();
  const cannot = !may('emails.edit')
    ? text.cannotEdit
    : inBlock
      ? text.cannotInBlock
      : inSynced
        ? text.cannotInSynced
        : blocks && patternsIn(blocks).length
          ? text.cannotTwice
          : undefined;
  const create = () =>
    run(async () => {
      const json = { name, category, synced, ...(blocks && { content: { format: 3, blocks } }) };
      const { id } = await api<{ id: string }>('/patterns', { json });
      onMade({ id, name: name.trim(), synced });
    });
  return (
    <Dialog
      large
      open
      onClose={onClose}
      onSubmit={create}
      title={blocks ? text.create : text.newPattern}
      intro={blocks && text.createText(blocks.length)}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{text.create}</Button>
        </>
      }
    >
      <Field
        label={text.name}
        error={problem}
        autoComplete="off"
        height={44}
        maxLength={200}
        autoFocus
        required
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <CategoryField value={category} onChange={setCategory} />
      <Switch
        label={text.synced}
        hint={cannot ?? text.syncedHint}
        on={synced}
        onChange={setSynced}
        disabled={!!cannot}
      />
    </Dialog>
  );
}
