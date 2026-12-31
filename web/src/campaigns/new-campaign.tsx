import { useState } from 'react';
import { useNavigate } from 'react-router';

import { api, useUser } from '@vocator/plugin-kit/screen';
import { Button, Field, NoAccess, Page, Stack, toast, useWords } from '@vocator/ui-kit';

import type { CampaignStart } from '../../../server/src/campaign-content.ts';
import { FormScreen, useKeepTyped } from '../form-screen.tsx';
import { lastAddress } from '../list-address.ts';
import { useCloseOver } from '../over.ts';
import { useFilledIn } from '../search/filled-in.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { newStart, StartChoice, startId } from './start-choice.tsx';
import { useChoices } from './use-choices.ts';
import { campaignWords } from './words.ts';

/** At `/campaigns/new`. The steps come after it, on the canvas. */
export function NewCampaign({ asPage }: { asPage?: boolean }) {
  const text = useWords(campaignWords);
  const own = useWords(words);
  const navigate = useNavigate();
  const back = lastAddress('/campaigns');
  const close = useCloseOver(back);
  const mayEdit = useUser().may('campaigns.edit');
  const given = useFilledIn('/campaigns/new');
  const [name, setName] = useState(given);
  const [start, setStart] = useState(newStart('form'));
  const typed = useKeepTyped(Boolean(name.trim() !== given || startId(start)));
  const { busy, run, problem } = useTask();
  if (!mayEdit) {
    return (
      <Page title={text.newCampaign} back={back}>
        <NoAccess />
      </Page>
    );
  }
  const make = () =>
    run(async () => {
      const json = { name, start };
      const { id } = await api<{ id: string }>('/campaigns', { json });
      typed.saved();
      toast({ title: text.made(`\u2068${name.trim()}\u2069`) });
      void navigate(`/campaigns/${id}`, { replace: true });
    });
  return (
    <FormScreen
      asPage={asPage}
      back={back}
      title={text.newCampaign}
      question={typed.question}
      onClose={() => typed.close(close)}
      onSubmit={make}
      actions={
        <>
          <Button type="button" kind="second" onClick={() => typed.close(close)}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{text.makeCampaign}</Button>
        </>
      }
    >
      <Fields {...{ name, setName, start, setStart, problem }} />
    </FormScreen>
  );
}

function Fields({
  name,
  setName,
  start,
  setStart,
  problem,
}: {
  name: string;
  setName: (name: string) => void;
  start: CampaignStart;
  setStart: (start: CampaignStart) => void;
  problem?: string;
}) {
  const text = useWords(campaignWords);
  const choices = useChoices().data;
  return (
    <Stack className="gap-5!">
      <Field
        label={text.name}
        hint={text.nameHint}
        error={problem}
        autoComplete="off"
        height={44}
        maxLength={200}
        autoFocus
        required
        value={name}
        onChange={({ target }) => setName(target.value)}
      />
      <section className="flex flex-col gap-4 border-t border-line pt-5">
        <StartChoice {...{ start, choices }} onChange={setStart} />
      </section>
    </Stack>
  );
}
