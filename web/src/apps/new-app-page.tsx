import { useState } from 'react';
import { useNavigate } from 'react-router';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import { Button, Content, Notice, Page, toast, useWords } from '@vocator/ui-kit';

import { useKeepTyped } from '../form-screen.tsx';
import type { Group } from '../settings/roles-page.tsx';
import { useTask } from '../use-task.ts';
import { AppFields, emptyDraft, fieldErrors, isSameDraft, misses, toNewJson } from './app-form.tsx';
import type { AppRole } from './apps.ts';
import { KeyDialog } from './key-dialogs.tsx';
import { appWords } from './words.ts';

/** Makes an app, and shows its key once. */
export function NewAppPage() {
  const text = useWords(appWords);
  const navigate = useNavigate();
  const { admin } = useUser();
  const about = useApi<{ groups: Group[]; roles: AppRole[]; today: string }>('/apps');
  const [draft, setDraft] = useState(emptyDraft);
  const [tried, setTried] = useState(false);
  const [made, setMade] = useState<{ id: string; key: string | null }>();
  const { busy, run, error, problem } = useTask();
  const typed = useKeepTyped(!isSameDraft(draft, emptyDraft));

  async function submit() {
    setTried(true);
    if (misses(draft)) {
      return;
    }
    await run(async () => {
      const reason = { text: text.reasonNew, action: text.makeApp };
      const json = toNewJson(draft, admin);
      setMade(await api<{ id: string; key: string | null }>('/apps', { json, reason }));
      typed.saved();
    });
  }

  return (
    <Page title={text.newApp} back="/settings/api">
      <Content {...about}>
        {({ groups, roles, today }) => (
          <form
            className="flex flex-col gap-8"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <AppFields
              isNew
              {...{ draft, groups, roles, today, tried, error, problem }}
              onChange={setDraft}
            />
            {problem && !fieldErrors.includes(error?.code ?? '') && (
              <Notice tone="bad" title={problem} />
            )}
            <div className="flex max-w-[760px] flex-wrap justify-end gap-2 max-sm:flex-col-reverse">
              <Button type="button" kind="second" onClick={() => navigate('/settings/api')}>
                {text.cancel}
              </Button>
              <Button busy={busy}>{text.makeApp}</Button>
            </div>
          </form>
        )}
      </Content>
      {made && (
        <KeyDialog
          app={{ ...draft, id: made.id }}
          value={made.key}
          onClose={() => {
            toast({ title: text.made(draft.name) });
            void navigate(`/settings/api/${made.id}`, { replace: true });
          }}
        />
      )}
      {typed.question}
    </Page>
  );
}
