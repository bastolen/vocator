import { useState } from 'react';
import { useNavigate } from 'react-router';

import { api, useUser } from '@vocator/plugin-kit/screen';
import { Button, Field, NoAccess, Page, Stack, TextArea, toast, useWords } from '@vocator/ui-kit';

import { FormScreen, useKeepTyped } from '../form-screen.tsx';
import { lastAddress } from '../list-address.ts';
import { useCloseOver } from '../over.ts';
import { useFilledIn } from '../search/filled-in.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { formWords } from './words.ts';

/** At `/forms/new`. The questions come after it, in the builder. */
export function NewForm({ asPage }: { asPage?: boolean }) {
  const text = useWords(formWords);
  const own = useWords(words);
  const navigate = useNavigate();
  const back = lastAddress('/forms');
  const close = useCloseOver(back);
  const mayEdit = useUser().may('forms.edit');
  const given = useFilledIn('/forms/new');
  const [name, setName] = useState(given);
  const [description, setDescription] = useState('');
  const typed = useKeepTyped(Boolean(name.trim() !== given || description.trim()));
  const { busy, run, problem } = useTask();
  if (!mayEdit) {
    return (
      <Page title={text.newForm} back={back}>
        <NoAccess />
      </Page>
    );
  }
  const make = () =>
    run(async () => {
      const { id } = await api<{ id: string }>('/forms', { json: { name, description } });
      typed.saved();
      toast({ title: text.made(`\u2068${name.trim()}\u2069`) });
      void navigate(`/forms/${id}?tab=editor`, { replace: true });
    });
  return (
    <FormScreen
      asPage={asPage}
      back={back}
      title={text.newForm}
      question={typed.question}
      onClose={() => typed.close(close)}
      onSubmit={make}
      actions={
        <>
          <Button type="button" kind="second" onClick={() => typed.close(close)}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{text.makeForm}</Button>
        </>
      }
    >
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
        <TextArea
          label={text.description}
          hint={text.descriptionHint}
          rows={3}
          maxLength={500}
          value={description}
          onChange={({ target }) => setDescription(target.value)}
        />
      </Stack>
    </FormScreen>
  );
}
