import { createRoot } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { LanguageProvider, Toasts } from '@vocator/ui-kit';

import '../style.css';
import { VocatorId } from './vocator-id.tsx';

const id = '01a2a9f4-b2fa-7455-90fc-11d59578350c';
let stop = () => {};
afterEach(() => stop());

test.each([
  [true, 'The Vocator ID is copied'],
  [false, 'Your browser does not allow copying. Select the ID instead.'],
])('copies the ID, or says that the browser does not allow it', async (allowed, message) => {
  const write = vi.spyOn(navigator.clipboard, 'writeText');
  if (allowed) {
    write.mockResolvedValue();
  } else {
    write.mockRejectedValue(new Error('Not allowed'));
  }
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <LanguageProvider>
      <VocatorId id={id} />
      <Toasts />
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
    vi.restoreAllMocks();
  };
  await expect.element(page.getByText(id)).toBeVisible();
  await page.getByRole('button', { name: 'Copy the Vocator ID' }).click();
  expect(write).toHaveBeenCalledWith(id);
  await expect.element(page.getByText(message)).toBeVisible();
});
