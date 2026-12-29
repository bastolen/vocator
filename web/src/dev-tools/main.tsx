/** The button with developer tools, on every page while you work on Vocator. It is not in a build. */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { loadAbout } from './api.ts';
import { DevTools } from './panel.tsx';

// Without an answer this is a real Vocator, or one that is open on another computer.
const about = await loadAbout().catch(() => undefined);
if (about) {
  const place = document.createElement('div');
  document.body.append(place);
  createRoot(place).render(
    <StrictMode>
      <DevTools about={about} />
    </StrictMode>,
  );
}
