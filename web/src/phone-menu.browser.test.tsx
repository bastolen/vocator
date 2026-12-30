import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { LanguageProvider, TabBar } from '@vocator/ui-kit';

import './style.css';
import { sure } from './sure.ts';

let stop = () => {};
afterEach(() => {
  stop();
  vi.restoreAllMocks();
});

test('the menu at the bottom does not stay above the keyboard of a phone', async () => {
  await page.viewport(390, 800);
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <LanguageProvider>
      <MemoryRouter>
        <div style={{ height: 2000 }} />
        <TabBar menu={{ open: false, onOpen: () => {} }} />
      </MemoryRouter>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
  };
  const menu = page.getByRole('navigation');
  await expect.element(menu).toBeInViewport();

  const view = sure(window.visualViewport);
  const height = vi.spyOn(view, 'height', 'get').mockReturnValue(450);
  view.dispatchEvent(new Event('resize'));
  await expect.element(menu).not.toBeInViewport();

  // Someone who zooms in also sees less of the page.
  vi.spyOn(view, 'scale', 'get').mockReturnValue(800 / 450);
  view.dispatchEvent(new Event('resize'));
  await expect.element(menu).toBeInViewport();
  height.mockRestore();
});
