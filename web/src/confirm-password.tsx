import { LockSimpleIcon } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';

import { api, setAskPassword, useUser, type Reason } from '@vocator/plugin-kit/screen';
import { Button, Dialog, PasswordField, useWords } from '@vocator/ui-kit';

import { sure } from './sure.ts';
import { useTask, useWait } from './use-task.ts';
import { words } from './words.ts';

/** Asks for the password before a change that matters, when the last time was a while ago. */
export function ConfirmPassword() {
  const text = useWords(words);
  const user = useUser();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<Reason>();
  const [password, setPassword] = useState('');
  const answer = useRef<(given: boolean) => void>(undefined);
  const { busy, run, error, problem, clear } = useTask();
  const wait = useWait(error);

  useEffect(() => {
    setAskPassword((reason) => {
      setReason(reason);
      setPassword('');
      setOpen(true);
      return new Promise((resolve) => (answer.current = resolve));
    });
  }, []);

  function close(given: boolean) {
    setOpen(false);
    clear();
    answer.current?.(given);
  }

  async function confirm() {
    if (wait) {
      return;
    }
    if (await run(() => api('/session/confirm', { json: { password } }))) {
      close(true);
    } else {
      setPassword('');
    }
  }

  return (
    <Dialog
      width="small"
      large
      open={open}
      onClose={() => close(false)}
      onSubmit={confirm}
      icon={LockSimpleIcon}
      tone="wine"
      title={text.stillYou(sure(user.name.split(' ')[0]))}
      intro={text.stillYouText(reason?.text ?? text.goOnWithThis)}
      actions={
        <>
          <Button type="button" kind="second" onClick={() => close(false)}>
            {text.cancel}
          </Button>
          <Button busy={busy} disabled={wait > 0}>
            {wait
              ? text.inSeconds(reason?.action ?? text.goOn, wait)
              : (reason?.action ?? text.goOn)}
          </Button>
        </>
      }
    >
      {/* Tells a password manager whose password this is. */}
      <input type="hidden" autoComplete="username" value={user.email} />
      <PasswordField
        label={text.password}
        height={44}
        autoComplete="current-password"
        autoFocus
        required
        value={password}
        error={problem}
        onChange={(event) => setPassword(event.target.value)}
      />
    </Dialog>
  );
}
