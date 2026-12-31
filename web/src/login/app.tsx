import { Navigate, Route, Routes } from 'react-router';

import { UserContext } from '@vocator/plugin-kit/screen';
import { DotContext } from '@vocator/ui-kit';

import { ConfirmPassword } from '../confirm-password.tsx';
import { Leave, wantedPage, WithSession, type Session } from '../session.tsx';
import { FirstAccount, SetupFlow } from '../setup/flow.tsx';
import { isDotOn } from '../show-dot.ts';
import { ChoosePassword } from './choose-password.tsx';
import { ForgotPassword, Login } from './login.tsx';
import { SetUpStep } from './set-up-step.tsx';

/** The screens for people who are not logged in yet. */
export function LoginApp() {
  return (
    <WithSession>
      {(session, reload) => (
        <DotContext value={isDotOn(session)}>
          <Screens session={session} reload={reload} />
        </DotContext>
      )}
    </WithSession>
  );
}

function Screens({ session, reload }: { session: Session; reload: () => void }) {
  const { user, settingUp, needsSetup, setup, setupReopened, canEmail } = session;
  const person = user ?? settingUp;

  return (
    <Routes>
      <Route path="/auth/choose-password" element={<ChoosePassword />} />
      {person && setup ? (
        <>
          <Route
            path="/auth/setup"
            element={
              <SetupFlow
                person={person}
                steps={setup}
                reopened={setupReopened}
                canEmail={canEmail}
                reload={reload}
              />
            }
          />
          <Route path="*" element={<Navigate to="/auth/setup" replace />} />
        </>
      ) : user ? (
        <Route path="*" element={<Leave to={wantedPage()} />} />
      ) : settingUp ? (
        <Route
          path="*"
          element={
            <UserContext value={{ ...settingUp, may: () => false }}>
              <SetUpStep onDone={reload} />
              <ConfirmPassword />
            </UserContext>
          }
        />
      ) : needsSetup && setup ? (
        <>
          <Route path="/setup" element={<FirstAccount steps={setup} onDone={reload} />} />
          <Route path="*" element={<Navigate to="/setup" replace />} />
        </>
      ) : (
        <>
          <Route path="/auth/login" element={<Login onDone={reload} />} />
          <Route path="/auth/forgot-password" element={<ForgotPassword canEmail={canEmail} />} />
          <Route path="*" element={<Navigate to="/auth/login" replace />} />
        </>
      )}
    </Routes>
  );
}
