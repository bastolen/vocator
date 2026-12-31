import { useState } from 'react';
import { useNavigate } from 'react-router';

import { api, useUser } from '@vocator/plugin-kit/screen';
import { Button, Dialog, Field, NoAccess, Page, toast, useWords } from '@vocator/ui-kit';

import type { RuleGroup } from '../../../server/src/rules.ts';
import { FormScreen, useKeepTyped } from '../form-screen.tsx';
import { lastAddress } from '../list-address.ts';
import { useCloseOver } from '../over.ts';
import { useFilledIn } from '../search/filled-in.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { segmentWords } from './words.ts';

/** Makes a segment with the rules of a filter, over the list that it filters. */
export function SaveAsSegment({ rules, onClose }: { rules: RuleGroup; onClose: () => void }) {
  const text = useWords(segmentWords);
  const navigate = useNavigate();
  return (
    <MakeSegment
      title={text.saveAs}
      intro={text.saveAsText}
      rules={rules}
      onClose={onClose}
      onMade={(id) => navigate(`/segments/${id}`)}
    />
  );
}

/** Makes a segment without leaving the page. */
export function MakeSegment({
  title,
  intro,
  rules,
  onClose,
  onMade,
}: {
  title: string;
  intro?: string;
  rules?: RuleGroup;
  onClose: () => void;
  onMade: (id: string) => void;
}) {
  const text = useWords(segmentWords);
  const own = useWords(words);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const { busy, run, problem } = useTask();
  const save = () =>
    run(async () => {
      const json = { name, description, rules };
      const { id } = await api<{ id: string }>('/segments', { json });
      toast({ title: text.made(`\u2068${name.trim()}\u2069`) });
      onMade(id);
    });
  return (
    <Dialog
      large
      open
      onClose={onClose}
      onSubmit={save}
      title={title}
      intro={intro}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{text.make}</Button>
        </>
      }
    >
      <SegmentFields
        {...{ name, description, problem }}
        onName={setName}
        onDescription={setDescription}
      />
    </Dialog>
  );
}

/** At `/segments/new`. The rules come after it, on the page of the segment. */
export function NewSegment({ asPage }: { asPage?: boolean }) {
  const text = useWords(segmentWords);
  const own = useWords(words);
  const navigate = useNavigate();
  const back = lastAddress('/segments');
  const close = useCloseOver(back);
  const mayEdit = useUser().may('segments.edit');
  const given = useFilledIn('/segments/new');
  const [name, setName] = useState(given);
  const [description, setDescription] = useState('');
  const typed = useKeepTyped(Boolean(name.trim() !== given || description.trim()));
  const { busy, run, problem } = useTask();
  if (!mayEdit) {
    return (
      <Page title={text.newSegment} back={back}>
        <NoAccess />
      </Page>
    );
  }
  const make = () =>
    run(async () => {
      const { id } = await api<{ id: string }>('/segments', { json: { name, description } });
      typed.saved();
      toast({ title: text.made(`\u2068${name.trim()}\u2069`) });
      void navigate(`/segments/${id}`, { replace: true });
    });
  return (
    <FormScreen
      asPage={asPage}
      back={back}
      title={text.newSegment}
      question={typed.question}
      onClose={() => typed.close(close)}
      onSubmit={make}
      actions={
        <>
          <Button type="button" kind="second" onClick={() => typed.close(close)}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{text.make}</Button>
        </>
      }
    >
      <SegmentFields
        {...{ name, description, problem }}
        onName={setName}
        onDescription={setDescription}
      />
    </FormScreen>
  );
}

export function SegmentFields({
  name,
  description,
  problem,
  onName,
  onDescription,
}: {
  name: string;
  description: string;
  problem?: string;
  onName: (name: string) => void;
  onDescription: (description: string) => void;
}) {
  const text = useWords(segmentWords);
  const shared = { height: 44 as const, autoComplete: 'off' };
  return (
    <>
      <Field
        {...shared}
        label={text.name}
        error={problem}
        maxLength={100}
        autoFocus
        required
        value={name}
        onChange={({ target }) => onName(target.value)}
      />
      <Field
        {...shared}
        label={text.description}
        hint={text.descriptionHint}
        maxLength={500}
        value={description}
        onChange={({ target }) => onDescription(target.value)}
      />
    </>
  );
}
