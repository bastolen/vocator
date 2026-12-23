import { UserContext } from '@vocator/plugin-kit/screen'
import { useState } from 'react'
import { Navigate, Route, Routes } from 'react-router'
import { ConfirmPassword } from '../confirm-password.tsx'
import { Leave, wantedPage, WithSession, type Session } from '../session.tsx'
import { ChoosePassword } from './choose-password.tsx'
import { ForgotPassword, Login } from './login.tsx'
import { SetUpStep } from './set-up-step.tsx'
import { Setup } from './setup.tsx'

/** The screens for people who are not logged in yet. */
export function LoginApp() {
  return (
    <WithSession>{(session, reload) => <Screens session={session} reload={reload} />}</WithSession>
  )
}

function Screens({ session, reload }: { session: Session; reload: () => void }) {
  const { user, settingUp, organisation, needsSetup, canEmail } = session
  // Who has just made their account in the setup.
  const [newUser, setNewUser] = useState<string>()

  function finishSetup(email?: string) {
    setNewUser(email)
    reload()
  }

  return (
    <Routes>
      <Route
        path="/auth/choose-password"
        element={<ChoosePassword organisation={organisation} />}
      />
      {user ? (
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
      ) : needsSetup ? (
        <>
          <Route path="/setup" element={<Setup onDone={finishSetup} />} />
          <Route path="*" element={<Navigate to="/setup" replace />} />
        </>
      ) : (
        <>
          <Route
            path="/auth/login"
            element={<Login organisation={organisation} newUser={newUser} onDone={reload} />}
          />
          <Route path="/auth/forgot-password" element={<ForgotPassword canEmail={canEmail} />} />
          <Route path="*" element={<Navigate to="/auth/login" replace />} />
        </>
      )}
    </Routes>
  )
}
