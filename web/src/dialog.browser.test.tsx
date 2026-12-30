import { createRoot } from 'react-dom/client';
import { afterEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';

import { Dialog, LanguageProvider } from '@vocator/ui-kit';

import './style.css';

let stop = () => {};
afterEach(() => stop());

test('a dialog that is higher than the screen opens at its top', async () => {
  await page.viewport(390, 700);
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <LanguageProvider>
      <Dialog open title="Wait" onClose={() => {}}>
        <div tabIndex={-1} style={{ height: 2000 }}>
          Everything about this step
        </div>
      </Dialog>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
  };
  await expect.element(page.getByRole('heading', { name: 'Wait' })).toBeInViewport();
  expect(page.getByRole('dialog').element().scrollTop).toBe(0);
});
