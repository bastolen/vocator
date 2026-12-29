import { useState } from 'react';

import { Button, Dialog, Notice, Stack, Switch, useWords } from '@vocator/ui-kit';

import { words } from '../words.ts';
import { entryWords } from './entry-words.ts';

/** Asks what happens in campaigns with an entry that is not spam after all. */
export function NotSpamDialog({
  starts,
  hasRun,
  busy,
  problem,
  onClose,
  onSave,
}: {
  /** Whether a campaign starts with this form. */
  starts: boolean;
  /** Whether the entry is on the route for suspected spam now. */
  hasRun: boolean;
  busy: boolean;
  problem?: string;
  onClose: () => void;
  onSave: (choices: { startsCampaigns: boolean; endsSpam: boolean }) => void;
}) {
  const text = useWords(entryWords);
  const own = useWords(words);
  const [startsCampaigns, setStarts] = useState(true);
  const [endsSpam, setEnds] = useState(true);
  return (
    <Dialog
      open
      title={text.notSpamTitle}
      intro={text.notSpamText}
      onClose={onClose}
      onSubmit={() => onSave({ startsCampaigns, endsSpam })}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{text.notSpam}</Button>
        </>
      }
    >
      <Stack>
        {problem && <Notice tone="bad">{problem}</Notice>}
        {starts && (
          <Switch
            label={text.startsCampaigns}
            hint={text.startsCampaignsHint}
            on={startsCampaigns}
            onChange={setStarts}
          />
        )}
        {hasRun && (
          <Switch label={text.endsSpam} hint={text.endsSpamHint} on={endsSpam} onChange={setEnds} />
        )}
      </Stack>
    </Dialog>
  );
}
