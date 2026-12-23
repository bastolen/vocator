import { LanguageProvider, Toasts } from '@vocator/ui-kit'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { App } from './app.tsx'
import './style.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LanguageProvider>
      <BrowserRouter>
        <App />
        <Toasts />
      </BrowserRouter>
    </LanguageProvider>
  </StrictMode>,
)
