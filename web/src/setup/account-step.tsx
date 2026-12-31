import { useState } from 'react';

import { api } from '@vocator/plugin-kit/screen';
import { Button, Field, NewPasswordField, Notice, useWords } from '@vocator/ui-kit';

import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { SetupButtons, setupForm, SetupLayout } from './layout.tsx';

/** A new Vocator has no users. Whoever opens it first makes their own account here, and is signed in. */
export function AccountStep({ onDone }: { onDone: () => void }) {
  const text = useWords(words);
  const [account, setAccount] = useState({ name: '', email: '', password: '' });
  const { busy, run, error, problem } = useTask();
  const tooLate = error?.code === 'already-set-up';
  const field = (name: keyof typeof account) => ({
    name,
    height: 48 as const,
    required: true,
    value: account[name],
    onChange: (event: { target: { value: string } }) =>
      setAccount({ ...account, [name]: event.target.value }),
  });

  return (
    <SetupLayout dot="call" title={text.setupTitle} intro={!tooLate && text.setupText}>
      <form
        className={setupForm}
        onSubmit={async (event) => {
          event.preventDefault();
          if (await run(() => api('/setup', { json: account }))) {
            onDone();
          }
        }}
      >
        {problem && <Notice tone="bad" title={problem} />}
        {tooLate ? (
          <Button autoFocus size="large" type="button" className="self-start" onClick={onDone}>
            {text.goToLogin}
          </Button>
        ) : (
          <>
            <Field {...field('name')} label={text.yourName} autoComplete="name" maxLength={200} />
            <Field
              {...field('email')}
              label={text.email}
              hint={text.emailHint}
              type="email"
              autoComplete="username"
            />
            <NewPasswordField {...field('password')} label={text.password} maxLength={128} />
            <SetupButtons>
              <Button size="large" busy={busy}>
                {text.createAccount}
              </Button>
            </SetupButtons>
          </>
        )}
      </form>
    </SetupLayout>
  );
}
