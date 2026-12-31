import { useState } from 'react';
import { useNavigate } from 'react-router';

import { api, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Field,
  NoAccess,
  Page,
  Stack,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { addressFrom } from '../../../server/src/page-content.ts';
import { FormScreen, useKeepTyped } from '../form-screen.tsx';
import { lastAddress } from '../list-address.ts';
import { useCloseOver } from '../over.ts';
import { useFilledIn } from '../search/filled-in.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { AddressField } from './address.tsx';
import { pageWords } from './words.ts';

/** At `/pages/new`. What is on it comes after it, in the editor. */
export function NewPage({ asPage }: { asPage?: boolean }) {
  const text = useWords(pageWords);
  const own = useWords(words);
  const { language } = useLanguage();
  const navigate = useNavigate();
  const back = lastAddress('/pages');
  const close = useCloseOver(back);
  const mayEdit = useUser().may('pages.edit');
  const given = useFilledIn('/pages/new');
  const [name, setName] = useState(given);
  /** Until someone changes it, the address follows the name. */
  const [address, setAddress] = useState<string>();
  const typed = useKeepTyped(Boolean(name.trim() !== given || address));
  const { busy, run, problem, clear } = useTask();
  if (!mayEdit) {
    return (
      <Page title={text.newPage} back={back}>
        <NoAccess />
      </Page>
    );
  }
  const make = () =>
    run(async () => {
      const json = { name, address, language };
      const { id } = await api<{ id: string }>('/pages', { json });
      typed.saved();
      toast({ title: text.made(`\u2068${name.trim()}\u2069`) });
      void navigate(`/pages/${id}?tab=editor`, { replace: true });
    });
  return (
    <FormScreen
      asPage={asPage}
      back={back}
      title={text.newPage}
      question={typed.question}
      onClose={() => typed.close(close)}
      onSubmit={make}
      actions={
        <>
          <Button type="button" kind="second" onClick={() => typed.close(close)}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{text.makePage}</Button>
        </>
      }
    >
      <Stack className="gap-5!">
        <Field
          label={text.name}
          hint={text.nameHint}
          autoComplete="off"
          height={44}
          maxLength={200}
          autoFocus
          required
          value={name}
          onChange={({ target }) => setName(target.value)}
        />
        <AddressField
          value={address ?? (name.trim() && addressFrom(name))}
          problem={problem}
          onChange={(address) => {
            clear();
            setAddress(address || undefined);
          }}
        />
      </Stack>
    </FormScreen>
  );
}
