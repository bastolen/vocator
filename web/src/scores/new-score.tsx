import { useState } from 'react';
import { useNavigate } from 'react-router';

import { api, useUser } from '@vocator/plugin-kit/screen';
import { Button, Field, NoAccess, Page, toast, useWords } from '@vocator/ui-kit';

import { FieldName, suggestName } from '../../../server/src/field-types.ts';
import { FormScreen, useKeepTyped } from '../form-screen.tsx';
import { useCloseOver } from '../over.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { isolate } from './use-scores.ts';
import { scoreWords } from './words.ts';

const back = '/contacts/scores';

/** At `/contacts/scores/new`. It starts with the usual levels, and its own page changes those. */
export function NewScore({ asPage }: { asPage?: boolean }) {
  const text = useWords(scoreWords);
  const own = useWords(words);
  const navigate = useNavigate();
  const close = useCloseOver(back);
  const mayEdit = useUser().may('scores.edit');
  const [title, setTitle] = useState('');
  /** Empty as long as it follows the title. */
  const [typedName, setTypedName] = useState('');
  const [description, setDescription] = useState('');
  const [wrong, setWrong] = useState(false);
  const typed = useKeepTyped(Boolean(title.trim() || typedName || description.trim()));
  const { busy, run, error, problem, clear } = useTask();
  const name = typedName || (title.trim() ? suggestName(title) : '');
  const isName = FieldName.safeParse(name).success;
  if (!mayEdit) {
    return (
      <Page title={text.newScore} back={back}>
        <NoAccess />
      </Page>
    );
  }
  async function make() {
    clear();
    setWrong(!title.trim() || !isName);
    if (!title.trim() || !isName) {
      return;
    }
    await run(async () => {
      const { id } = await api<{ id: string }>('/scores', { json: { title, name, description } });
      typed.saved();
      toast({ title: text.made(isolate(title.trim())) });
      void navigate(`${back}/${id}`, { replace: true });
    });
  }
  const isNameTaken = error?.code === 'score-name-taken';
  const shared = { height: 44 as const, autoComplete: 'off' };
  return (
    <FormScreen
      asPage={asPage}
      back={back}
      title={text.newScore}
      question={typed.question}
      onClose={() => typed.close(close)}
      onSubmit={() => void make()}
      actions={
        <>
          <Button type="button" kind="second" onClick={() => typed.close(close)}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{text.make}</Button>
        </>
      }
    >
      <Field
        {...shared}
        autoFocus
        label={text.title}
        hint={text.titleHint}
        maxLength={60}
        value={title}
        error={wrong && !title.trim() ? text.titleMissing : isNameTaken ? undefined : problem}
        onChange={({ target }) => setTitle(target.value)}
      />
      <Field
        {...shared}
        label={text.apiName}
        hint={text.apiNameHint}
        dir="ltr"
        autoCapitalize="off"
        spellCheck={false}
        maxLength={60}
        value={name}
        error={wrong && title.trim() && !isName ? text.badName : isNameTaken ? problem : undefined}
        onChange={({ target }) => setTypedName(target.value)}
      />
      <Field
        {...shared}
        label={text.description}
        hint={text.descriptionHint}
        maxLength={500}
        value={description}
        onChange={({ target }) => setDescription(target.value)}
      />
    </FormScreen>
  );
}
