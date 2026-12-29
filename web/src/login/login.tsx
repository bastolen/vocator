import { EnvelopeSimpleIcon, FingerprintIcon, WarningIcon } from '@phosphor-icons/react';
import { useRef, useState } from 'react';

import { api } from '@vocator/plugin-kit/screen';
import { Button, Field, Notice, PasswordField, TextLink, useWords } from '@vocator/ui-kit';

import { canUsePasskeys, signInWithPasskey } from '../passkeys.ts';
import { checkLoggedIn } from '../session.tsx';
import { useTask, useWait } from '../use-task.ts';
import { words } from '../words.ts';
import { CodeStep, type SecondStep } from './code-step.tsx';
import { BackToLogin, loginButton, loginForm, LoginLayout } from './layout.tsx';

/** The login page, with the second step for those who have one. */
export function Login({
  newUser,
  onDone,
}: {
  /** The email address of someone who comes from the setup. */
  newUser?: string;
  onDone: () => void;
}) {
  const text = useWords(words);
  const [email, setEmail] = useState(newUser ?? '');
  const [password, setPassword] = useState('');
  const passwordField = useRef<HTMLInputElement>(null);
  const { busy, run, error, problem } = useTask();
  const [steps, setSteps] = useState<SecondStep>();
  const wait = useWait(error);
  const refused = error?.code === 'INVALID_EMAIL_OR_PASSWORD' || error?.code === 'too-many';

  async function logIn() {
    const json = { email, password };
    let next: SecondStep | undefined;
    const work = async () => {
      next = (await api<{ secondStep?: SecondStep }>('/auth/sign-in/email', { json })).secondStep;
      if (!next) {
        await checkLoggedIn();
      }
    };
    if (await run(work)) {
      return next ? setSteps(next) : onDone();
    }
    setPassword('');
    passwordField.current?.focus();
  }

  if (steps) {
    const back = () => {
      setPassword('');
      setSteps(undefined);
    };
    return <CodeStep steps={steps} onDone={onDone} onBack={back} />;
  }
  return (
    <LoginLayout
      title={newUser ? text.accountReady : text.welcomeBack}
      intro={newUser ? text.accountReadyText : text.logInTo}
    >
      {problem && (
        <div className="mt-7">
          <Notice
            stacked
            tone="bad"
            icon={WarningIcon}
            title={error?.code === 'too-many' ? text.tooManyTitle : problem}
          >
            {error?.wait ? (
              <>
                {/* Read aloud once, and not again every second. */}
                <span className="sr-only">{text.tryAgainIn(error.wait)}</span>
                <span aria-hidden>{wait ? text.tryAgainIn(wait) : text.tryAgainNow}</span>
              </>
            ) : (
              refused && text.checkBoth
            )}
          </Notice>
        </div>
      )}
      <form
        className={problem ? 'mt-[22px] flex flex-col gap-5' : loginForm}
        onSubmit={(event) => {
          event.preventDefault();
          void logIn();
        }}
      >
        <Field
          label={text.email}
          type="email"
          name="email"
          autoComplete="username"
          height={48}
          required
          invalid={refused}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <PasswordField
          ref={passwordField}
          label={text.password}
          name="password"
          autoComplete="current-password"
          height={48}
          required
          invalid={refused}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          aside={
            <TextLink alone to="/auth/forgot-password">
              {text.forgotIt}
            </TextLink>
          }
        />
        <Button size="large" className={loginButton} busy={busy} disabled={wait > 0}>
          {wait ? text.inSeconds(text.logIn, wait) : text.logIn}
        </Button>
      </form>
      {canUsePasskeys() && (
        <Button
          kind="second"
          icon={FingerprintIcon}
          className="mt-3 h-[50px]! w-full"
          onClick={async () => (await run(signInWithPasskey)) && onDone()}
        >
          {text.logInWithPasskey}
        </Button>
      )}
      <p className="mt-[22px] text-text-muted lg:mt-[30px]">
        {error?.wait ? text.waitGetsLonger : !newUser && text.noAccount}
      </p>
    </LoginLayout>
  );
}

export function ForgotPassword({ canEmail }: { canEmail: boolean }) {
  const text = useWords(words);
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const { busy, run, problem } = useTask();

  if (sent) {
    return (
      <LoginLayout icon={EnvelopeSimpleIcon} title={text.lookInInbox} intro={text.linkSent(email)}>
        <div className="mt-[30px] border-t border-line pt-[22px]">
          <h2 className="text-base font-semibold">{text.nothingThere}</h2>
          <p className="mt-1 text-[15px] leading-[23px] text-text-muted">{text.nothingThereText}</p>
        </div>
        <BackToLogin />
      </LoginLayout>
    );
  }
  if (!canEmail) {
    return (
      <LoginLayout title={text.newPasswordTitle} intro={text.cannotEmail}>
        <BackToLogin />
      </LoginLayout>
    );
  }
  return (
    <LoginLayout title={text.newPasswordTitle} intro={text.newPasswordIntro}>
      <form
        className={loginForm}
        onSubmit={async (event) => {
          event.preventDefault();
          const ask = () => api('/auth/request-password-reset', { json: { email } });
          if (await run(ask)) {
            setSent(true);
          }
        }}
      >
        <Field
          label={text.email}
          type="email"
          name="email"
          autoComplete="username"
          height={48}
          required
          error={problem}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <Button size="large" className={loginButton} busy={busy}>
          {text.sendLink}
        </Button>
      </form>
      <BackToLogin />
    </LoginLayout>
  );
}
