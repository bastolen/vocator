import { LanguageProvider, Toasts } from '@vocator/ui-kit'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { App } from './app.tsx'
import { LoginApp } from './login/app.tsx'
import { isWorkspace } from './session.tsx'
import './style.css'

// Everything for users is under /auth, so all other addresses are free for something else.
// With `basename`, a link to /settings goes to /auth/settings, also in a plugin.
const basename = '/auth'
const loggedIn = isWorkspace(location.pathname)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LanguageProvider>
      <BrowserRouter basename={loggedIn ? basename : undefined}>
        {loggedIn ? <App /> : <LoginApp />}
        <Toasts />
      </BrowserRouter>
    </LanguageProvider>
  </StrictMode>,
)
