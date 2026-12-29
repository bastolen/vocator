import { useState } from 'react';

import { api, useApi } from '@vocator/plugin-kit/screen';
import {
  Button,
  ChoiceField,
  Content,
  Dialog,
  Notice,
  TextLink,
  toast,
  useWords,
} from '@vocator/ui-kit';

import type { HandResult } from '../../../server/src/campaign-runs.ts';
import type { CampaignRow } from '../../../server/src/campaigns.ts';
import { campaignWords } from '../campaigns/words.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';

/** The campaigns that someone can start now. During a pause, a start is kept. */
export function CampaignChoice({
  value,
  onChange,
  error,
}: {
  value: string;
  onChange: (campaign: string) => void;
  error?: string;
}) {
  const text = useWords(campaignWords);
  const campaigns = useApi<Pick<CampaignRow, 'id' | 'name' | 'status'>[]>('/campaigns');
  return (
    <Content {...campaigns} kind="form">
      {(all) => {
        const live = all.filter(({ status }) => status === 'live' || status === 'paused');
        if (!live.length) {
          return (
            <Notice title={text.noneLive}>
              {text.noneLiveText} <TextLink to="/campaigns">{text.toCampaigns}</TextLink>
            </Notice>
          );
        }
        return (
          <ChoiceField
            label={text.whichCampaign}
            hint={text.byHandHint}
            placeholder={text.chooseCampaign}
            {...{ value, onChange, error }}
            options={live
              .toSorted((a, b) => a.name.localeCompare(b.name))
              .map(({ id, name, status }) => ({
                ...{ value: id, label: name },
                ...(status === 'paused' && { detail: text.statuses.paused }),
              }))}
          />
        );
      }}
    </Content>
  );
}

/** Starts a campaign for one contact, from their page. */
export function AddToCampaign({
  contact,
  name,
  onClose,
  onAdded,
}: {
  contact: string;
  name: string;
  onClose: () => void;
  onAdded: () => void;
}) {
  const text = useWords(campaignWords);
  const own = useWords(words);
  const [campaign, setCampaign] = useState('');
  const [isAsked, setAsked] = useState(false);
  const { busy, run, problem } = useTask();
  async function add() {
    setAsked(true);
    if (!campaign) {
      return;
    }
    await run(async () => {
      const { result } = await api<{ result: HandResult }>(`/campaigns/${campaign}/people`, {
        json: { contact },
      });
      const isIn = result === 'started' || result === 'kept';
      toast({
        kind: isIn ? 'done' : 'info',
        title: text.results[result](name),
        detail: isIn ? undefined : text.resultsText[result],
      });
      onAdded();
    });
  }
  return (
    <Dialog
      open
      width="medium"
      onClose={onClose}
      onSubmit={add}
      title={text.addPerson}
      intro={text.addPersonText(name)}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{text.addPerson}</Button>
        </>
      }
    >
      <CampaignChoice
        value={campaign}
        onChange={setCampaign}
        error={problem ?? (isAsked && !campaign ? text.campaignNeeded : undefined)}
      />
    </Dialog>
  );
}
