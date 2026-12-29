import { useState } from 'react';

import { UserContext } from '@vocator/plugin-kit/screen';

import type { SetupStep } from '../../../server/src/setup.ts';
import { ConfirmPassword } from '../confirm-password.tsx';
import { SetUpStep } from '../login/set-up-step.tsx';
import type { Session } from '../session.tsx';
import { sure } from '../sure.ts';
import { AccountStep } from './account-step.tsx';
import { BasicsStep } from './basics-step.tsx';
import { ColleaguesStep } from './colleagues-step.tsx';
import { EmailStep } from './email-step.tsx';
import { canOpen, SetupLayout, SetupProgress } from './layout.tsx';
import { PluginStep } from './plugin-step.tsx';
import { ServerStep } from './server-step.tsx';
import { WebsiteStep } from './website-step.tsx';

/** The first account, at /setup, where nobody is signed in yet. */
export function FirstAccount({ steps, onDone }: { steps: SetupStep[]; onDone: () => void }) {
  return (
    <SetupProgress steps={steps} current="account">
      <AccountStep onDone={onDone} />
    </SetupProgress>
  );
}

/**
 * The other steps, at /auth/setup, for administrators until the setup is finished. It goes on at the
 * first step that is not done. Whoever opens it again goes through the ones that can still change.
 */
export function SetupFlow({
  person,
  steps,
  reopened,
  canEmail,
  reload,
  leave = () => location.replace('/auth'),
}: {
  person: NonNullable<Session['user']>;
  steps: SetupStep[];
  reopened: boolean;
  canEmail: boolean;
  reload: () => void;
  leave?: () => void;
}) {
  const [chosen, setChosen] = useState<SetupStep['key'] | undefined>(
    reopened ? steps.find((step) => canOpen(step, reopened))?.key : undefined,
  );
  // Without a second step nothing else can be saved.
  const open = steps.find(({ done, skipped }) => !done && !skipped) ?? sure(steps.at(-1));
  const step = open.key === 'two-step' ? open : (steps.find(({ key }) => key === chosen) ?? open);
  const current = step.key;
  const goOn = () => {
    setChosen(steps[steps.findIndex(({ key }) => key === current) + 1]?.key);
    reload();
  };
  return (
    <UserContext value={{ ...person, may: (key) => person.admin || key in person.permissions }}>
      <SetupProgress
        steps={steps}
        current={current}
        reopened={reopened}
        onChoose={(key) => {
          setChosen(key);
          // What someone did can have finished the step that they leave, such as an invitation.
          reload();
        }}
        onSkipped={goOn}
      >
        {current === 'basics' ? (
          <BasicsStep onDone={goOn} />
        ) : current === 'email' ? (
          <EmailStep onDone={goOn} />
        ) : current === 'website' ? (
          <WebsiteStep onDone={goOn} />
        ) : current === 'colleagues' ? (
          <ColleaguesStep canEmail={canEmail} onDone={goOn} />
        ) : current === 'server' ? (
          <ServerStep onDone={leave} />
        ) : current === 'two-step' ? (
          <SetUpStep layout={SetupLayout} onDone={reload} />
        ) : (
          <PluginStep key={current} step={step} onDone={goOn} />
        )}
      </SetupProgress>
      <ConfirmPassword />
    </UserContext>
  );
}
