import {
  DeviceMobileIcon,
  FingerprintIcon,
  KeyIcon,
  ShieldCheckIcon,
  SignOutIcon,
} from '@phosphor-icons/react';
import { useState, type ComponentType } from 'react';

import { Button, Notice, useWords } from '@vocator/ui-kit';

import { BackupCodes, useNewApp } from '../add-step.tsx';
import { readDevice } from '../device.ts';
import { addPasskey, canUsePasskeys } from '../passkeys.ts';
import { sure } from '../sure.ts';
import { useLogOut } from '../use-log-out.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { loginButton, loginForm, LoginLayout, type ScreenProps } from './layout.tsx';

/** For an administrator without a second step, who can do nothing else before this. */
export function SetUpStep({
  layout: Layout = LoginLayout,
  onDone,
}: {
  /** What is around it. The setup shows its steps next to it. */
  layout?: ComponentType<ScreenProps>;
  onDone: () => void;
}) {
  const text = useWords(words);
  const [codes, setCodes] = useState<string[]>();
  const logOut = useLogOut();
  const { busy, run, problem } = useTask();
  const added = (codes?: string[]) => (codes ? setCodes(codes) : onDone());
  const newApp = useNewApp(added);

  if (codes) {
    return (
      <Layout icon={KeyIcon} title={text.keepCodes} intro={text.keepCodesText}>
        <div className={loginForm}>
          <BackupCodes codes={codes} />
          <Button size="large" className={loginButton} onClick={onDone}>
            {text.keptCodes}
          </Button>
        </div>
      </Layout>
    );
  }

  if (newApp.app) {
    return (
      <Layout icon={DeviceMobileIcon} title={text.addApp} intro={text.addAppText}>
        <form
          className={loginForm}
          onSubmit={(event) => {
            event.preventDefault();
            void newApp.confirm();
          }}
        >
          {newApp.fields}
          <Button size="large" className={loginButton} busy={newApp.busy}>
            {text.goOn}
          </Button>
          <Button type="button" kind="quiet" className="self-start" onClick={newApp.stop}>
            {text.chooseOther}
          </Button>
        </form>
      </Layout>
    );
  }

  const reason = { text: text.reasonPasskey, action: text.goOn };
  const name = text.deviceName(readDevice(navigator.userAgent));
  return (
    <Layout icon={ShieldCheckIcon} title={text.protectAccount} intro={text.protectAccountText}>
      <div className={loginForm}>
        {(problem ?? newApp.problem) && (
          <Notice tone="bad" title={sure(problem ?? newApp.problem)} />
        )}
        {canUsePasskeys() && (
          <Choice text={text.passkeyText}>
            <Button
              size="large"
              icon={FingerprintIcon}
              className="w-full"
              busy={busy}
              onClick={() => run(async () => added((await addPasskey(name, reason)).backupCodes))}
            >
              {text.addPasskey}
            </Button>
          </Choice>
        )}
        <Choice text={text.appText}>
          <Button
            size="large"
            kind={canUsePasskeys() ? 'second' : undefined}
            icon={DeviceMobileIcon}
            className="w-full"
            busy={newApp.busy}
            onClick={newApp.start}
          >
            {text.addApp}
          </Button>
        </Choice>
      </div>
      <Button kind="quiet" icon={SignOutIcon} className="mt-6 self-start" onClick={() => logOut()}>
        {text.logOut}
      </Button>
    </Layout>
  );
}

function Choice({ text, children }: { text: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      {children}
      <p className="text-text-muted">{text}</p>
    </div>
  );
}
