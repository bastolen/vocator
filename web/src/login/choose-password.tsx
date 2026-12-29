import { ClockIcon } from '@phosphor-icons/react';
import { useCallback, useEffect, useState } from 'react';

import { api, ApiError } from '@vocator/plugin-kit/screen';
import { Avatar, Button, Failed, Field, NewPasswordField, Notice, useWords } from '@vocator/ui-kit';

import { sure } from '../sure.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { CodeStep, type SecondStep } from './code-step.tsx';
import { loginButton, loginForm, LoginLayout } from './layout.tsx';

interface Person {
  name: string;
  email: string;
  invitedBy: string | null;
  /** Whether this is their first password. */
  invited: boolean;
}

const open = (path: string) => location.replace(path);

/** Where the link in an invitation goes, and the one for a forgotten password. */
export function ChoosePassword() {
  const [token] = useState(() => location.hash.slice(1));
  const [person, setPerson] = useState<Person>();
  const [failure, setFailure] = useState<unknown>();

  const load = useCallback(
    () => void api<Person>('/link', { json: { token } }).then(setPerson, setFailure),
    [token],
  );
  useEffect(load, [load]);

  if (failure instanceof ApiError) {
    return <LinkExpired />;
  }
  if (failure) {
    return (
      <Failed
        onRetry={() => {
          setFailure(undefined);
          load();
        }}
      />
    );
  }
  if (!person) {
    return null;
  }
  return <PasswordForm token={token} person={person} />;
}

/** Someone chooses a password here, after an invitation or because they forgot it. */
function PasswordForm({ token, person }: { token: string; person: Person }) {
  const text = useWords(words);
  const [name, setName] = useState(person.name);
  const [password, setPassword] = useState('');
  const [steps, setSteps] = useState<SecondStep>();
  const { busy, run, problem } = useTask();

  async function save() {
    const json = { token, password, name };
    let next: SecondStep | undefined;
    const work = async () => {
      next = (await api<{ secondStep?: SecondStep }>('/link/use', { json })).secondStep;
    };
    if (!(await run(work))) {
      return;
    }
    if (next) {
      setSteps(next);
    } else {
      open('/auth');
    }
  }

  if (steps) {
    return (
      <CodeStep steps={steps} onDone={() => open('/auth')} onBack={() => open('/auth/login')} />
    );
  }

  return (
    <LoginLayout
      above={
        person.invited &&
        person.invitedBy && (
          <div className="mb-[22px] flex items-center gap-3 text-[15.5px] leading-[22px]">
            <Avatar name={person.invitedBy} size={44} />
            <p>
              <b className="font-semibold">
                <bdi>{person.invitedBy}</bdi>
              </b>{' '}
              {text.invitedYouTo}
              <br />
              Vocator.
            </p>
          </div>
        )
      }
      title={person.invited ? text.welcome(sure(person.name.split(' ')[0])) : text.newPasswordTitle}
      intro={person.invited ? text.welcomeText : text.chooseNewText}
    >
      <form
        className={loginForm}
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        {problem && <Notice tone="bad" title={problem} />}
        {person.invited && (
          <Field
            label={text.yourName}
            name="name"
            autoComplete="name"
            height={48}
            maxLength={200}
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        )}
        <div className="flex flex-col gap-1.5">
          <span className="text-[13.5px] leading-[18px] font-semibold">{text.email}</span>
          <span className="text-base break-words">
            <bdi>{person.email}</bdi>
          </span>
        </div>
        <input type="hidden" autoComplete="username" value={person.email} />
        <NewPasswordField
          label={person.invited ? text.password : text.newPassword}
          name="password"
          height={48}
          minLength={12}
          maxLength={128}
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <Button size="large" className={loginButton} busy={busy}>
          {person.invited ? text.startUsing : text.saveAndLogIn}
        </Button>
      </form>
    </LoginLayout>
  );
}

function LinkExpired() {
  const text = useWords(words);
  return (
    <LoginLayout
      icon={ClockIcon}
      tone="quiet"
      title={text.linkExpired}
      intro={text.linkExpiredText}
    >
      <Button to="/auth/login" size="large" className="mt-[34px] h-[50px]! w-full">
        {text.goToLogin}
      </Button>
    </LoginLayout>
  );
}
