import {
  DeviceMobileIcon,
  EnvelopeSimpleIcon,
  FingerprintIcon,
  KeyIcon,
  WarningIcon,
} from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';

import { api } from '@vocator/plugin-kit/screen';
import { Button, Field, Notice, useWords } from '@vocator/ui-kit';

import { CodeField } from '../add-step.tsx';
import { canUsePasskeys, signInWithPasskey } from '../passkeys.ts';
import { checkLoggedIn } from '../session.tsx';
import { sure } from '../sure.ts';
import { useTask, useWait } from '../use-task.ts';
import { words } from '../words.ts';
import { loginButton, loginForm, LoginLayout } from './layout.tsx';

/** What someone can use besides their password. */
export interface SecondStep {
  app: boolean;
  email: boolean;
  passkey: boolean;
}

type Way = keyof SecondStep | 'backup';

const icons = {
  app: DeviceMobileIcon,
  email: EnvelopeSimpleIcon,
  passkey: FingerprintIcon,
  backup: KeyIcon,
};

const paths = { app: 'verify-totp', email: 'verify-otp', backup: 'verify-backup-code' };

/** After these, only signing in again helps. */
const over = ['INVALID_TWO_FACTOR_COOKIE', 'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE'];

/** The screen after the right password, for someone with a second step. */
export function CodeStep({
  steps,
  onDone,
  onBack,
}: {
  steps: SecondStep;
  onDone: () => void;
  onBack: () => void;
}) {
  const text = useWords(words);
  const passkey = steps.passkey && canUsePasskeys();
  const ways = (['app', 'passkey', 'email', 'backup'] as const).filter((way) =>
    way === 'passkey' ? passkey : way === 'backup' || steps[way],
  );
  const [way, setWay] = useState<Way>(sure(ways[0]));
  const [code, setCode] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const [sentAgain, setSentAgain] = useState(false);
  const { busy, run, error, problem, clear } = useTask();
  const wait = useWait(error);
  const isOver = over.includes(error?.code ?? '');

  const send = () => run(() => api('/auth/two-factor/send-otp', { json: {} }));
  const started = useRef(false);
  useEffect(() => {
    if (started.current || way !== 'email') {
      return;
    }
    started.current = true;
    void send();
  });

  // Someone can type right away. This comes after the title of the screen, which takes the focus too.
  useEffect(() => field.current?.focus(), [way]);

  function choose(next: Way) {
    clear();
    setCode('');
    setSentAgain(false);
    setWay(next);
  }

  async function confirm() {
    if (way === 'passkey') {
      return (await run(signInWithPasskey)) && onDone();
    }
    // A backup code has capitals and a dash that count, so only spaces go.
    const json = { code: code.replace(/\s/g, '') };
    const work = async () => {
      await api(`/auth/two-factor/${paths[way]}`, { json });
      await checkLoggedIn();
    };
    if (await run(work)) {
      return onDone();
    }
    setCode('');
    field.current?.focus();
  }

  return (
    <LoginLayout icon={icons[way]} title={text.oneMoreStep} intro={text.stepIntro[way]}>
      {isOver ? (
        <div className="mt-7 flex flex-col gap-5">
          <Notice tone="bad" title={sure(problem)} />
          <Button size="large" className={loginButton} onClick={onBack}>
            {text.logInAgain}
          </Button>
        </div>
      ) : (
        <>
          <form
            className={loginForm}
            onSubmit={(event) => {
              event.preventDefault();
              void confirm();
            }}
          >
            {way === 'passkey' ? (
              problem && <Notice tone="bad" icon={WarningIcon} title={problem} />
            ) : way === 'backup' ? (
              <Field
                key={way}
                ref={field}
                label={text.backupCode}
                dir="ltr"
                height={48}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={20}
                required
                value={code}
                error={problem}
                onChange={(event) => setCode(event.target.value)}
              />
            ) : (
              <CodeField
                key={way}
                ref={field}
                label={text.code}
                height={48}
                value={code}
                error={problem}
                onType={setCode}
              />
            )}
            <Button size="large" className={loginButton} busy={busy} disabled={wait > 0}>
              {wait
                ? text.inSeconds(text.logIn, wait)
                : way === 'passkey'
                  ? text.usePasskey
                  : text.logIn}
            </Button>
          </form>
          <div className="mt-6 flex flex-col items-start gap-1 border-t border-line pt-4">
            {way === 'email' && (
              <Button
                kind="quiet"
                onClick={async () => {
                  setSentAgain(false);
                  if (await send()) {
                    setSentAgain(true);
                  }
                }}
              >
                {text.sendAgain}
              </Button>
            )}
            <p role="status" className="px-3 text-text-muted empty:hidden">
              {sentAgain && text.newCodeSent}
            </p>
            {ways
              .filter((other) => other !== way)
              .map((other) => (
                <Button key={other} kind="quiet" icon={icons[other]} onClick={() => choose(other)}>
                  {text.useInstead[other]}
                </Button>
              ))}
            <Button kind="quiet" onClick={onBack}>
              {text.backToLogin}
            </Button>
          </div>
        </>
      )}
    </LoginLayout>
  );
}
