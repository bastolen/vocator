import { useState } from 'react';

import { UserContext } from '@vocator/plugin-kit/screen';

import type { SetupStep } from '../../../server/src/setup.ts';
import { ConfirmPassword } from '../confirm-password.tsx';
import { SetUpStep } from '../login/set-up-step.tsx';
import type { Session } from '../session.tsx';
import { sure } from '../sure.ts';
import { AccountStep } from './account-step.tsx';
import { BasicsStep } from './basics-step.tsx';
import { canReopen, SetupLayout, SetupProgress } from './layout.tsx';
import { ServerStep } from './server-step.tsx';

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
  reload,
  leave = () => location.replace('/auth'),
}: {
  person: NonNullable<Session['user']>;
  steps: SetupStep[];
  reopened: boolean;
  reload: () => void;
  leave?: () => void;
}) {
  const [chosen, setChosen] = useState<SetupStep['key'] | undefined>(
    reopened ? steps.find(canReopen)?.key : undefined,
  );
  // Without a second step nothing else can be saved.
  const open = steps.find(({ done }) => !done) ?? sure(steps.at(-1));
  const current = open.key === 'two-step' ? open.key : (chosen ?? open.key);
  const goOn = () => {
    setChosen(steps[steps.findIndex(({ key }) => key === current) + 1]?.key);
    reload();
  };
  return (
    <UserContext value={{ ...person, may: (key) => person.admin || key in person.permissions }}>
      <SetupProgress steps={steps} current={current} onChoose={setChosen}>
        {current === 'basics' ? (
          <BasicsStep onDone={goOn} />
        ) : current === 'server' ? (
          <ServerStep onDone={leave} />
        ) : (
          <SetUpStep layout={SetupLayout} onDone={reload} />
        )}
      </SetupProgress>
      <ConfirmPassword />
    </UserContext>
  );
}
