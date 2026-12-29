import type { ReactNode } from 'react';

import { api } from '@vocator/plugin-kit/screen';
import type { Unchecked } from '@vocator/plugin-kit/screen';
import { Button, Dialog, Segmented, toast, useWords } from '@vocator/ui-kit';

import type { Draft } from '../emails/draft.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';

/** For what has a draft and one version that is live: a pattern and a form. */

export type Version = 'draft' | 'live';

/** Says what others get now. Someone can look at the draft and at what is live. */
export function Which({
  text,
  published,
  which,
  onWhich,
  more,
  children,
}: {
  text: { version: string; draft: string; live: string };
  published: boolean;
  which: Version;
  onWhich: (which: Version) => void;
  /** Something at the end. */
  more?: ReactNode;
  children: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
      {published && (
        <Segmented
          label={text.version}
          value={which}
          onChange={onWhich}
          options={[
            { value: 'draft', label: text.draft },
            { value: 'live', label: text.live },
          ]}
        />
      )}
      <p className="text-text-muted">{children}</p>
      {more}
    </div>
  );
}

export function Discard({
  text,
  draft,
  onClose,
  onDone,
}: {
  text: Record<'discard' | 'discardTitle' | 'discardText' | 'discarded', string>;
  draft: Draft<Unchecked, Unchecked>;
  onClose: () => void;
  onDone: () => void;
}) {
  const own = useWords(words);
  const { busy, run, problem } = useTask();
  const discard = () =>
    run(async () => {
      // The page says why when this does not work.
      if (!(await draft.flush())) {
        return onClose();
      }
      const json = { revision: draft.get().revision };
      await api(`${draft.path}/discard`, { json });
      draft.reset(await draft.load());
      toast({ title: text.discarded });
      onDone();
    });
  return (
    <Dialog
      open
      onClose={onClose}
      onSubmit={discard}
      title={text.discardTitle}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button kind="danger" busy={busy}>
            {text.discard}
          </Button>
        </>
      }
    >
      <p>{text.discardText}</p>
      {problem && <p className="text-danger">{problem}</p>}
    </Dialog>
  );
}
