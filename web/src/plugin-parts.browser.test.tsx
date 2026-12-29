import { createRoot } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider } from '@vocator/ui-kit';

import './style.css';
import type { Plugin } from './app.tsx';
import { AddedSections, EmailSections, PluginPartsProvider } from './plugin-parts.tsx';

let stop = () => {};
afterEach(() => stop());

const code = `export const parts = {
  greeting: { Part: () => 'Hello there' },
  broken: { Part() { throw new Error('broken'); } },
  email: { Part: ({ email }) => 'About ' + email.name },
}`;
const part = (place: string, key: string, title: string, permission?: string) => ({
  ...{ place, key, title, titles: {} },
  ...(permission && { permission }),
});
const plugin = {
  ...{ id: 'hello', title: 'Hello', error: null, style: null },
  screen: `data:text/javascript,${encodeURIComponent(code)}`,
  parts: [
    part('account.section', 'greeting', 'Greeting'),
    part('account.section', 'broken', 'Broken'),
    part('account.section', 'greeting', 'Secret', 'hello.secret'),
    part('users.section', 'greeting', 'Colleagues'),
    part('email.section', 'email', 'Email'),
  ],
} as unknown as Plugin;

function show(children: React.ReactNode) {
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <LanguageProvider>
      <UserContext value={{ may: () => false } as unknown as CurrentUser}>
        <PluginPartsProvider plugins={[plugin]}>{children}</PluginPartsProvider>
      </UserContext>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
  };
}

const shown = () => document.body.innerText;
const heading = (name: string) => page.getByRole('heading', { name });

test('shows the parts of plugins for a page, and only a broken one shows a message', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  show(<AddedSections place="account.section" />);
  await expect.element(heading('Greeting')).toBeVisible();
  await expect.poll(shown).toContain('Hello there');
  await expect.element(heading('Broken')).toBeVisible();
  await expect.poll(shown).toContain('Hello could not be shown');
  // Not without the permission, and not those of another page.
  expect(heading('Secret').elements()).toHaveLength(0);
  expect(heading('Colleagues').elements()).toHaveLength(0);
  error.mockRestore();
});

test('says to a part below the editor which email it is', async () => {
  show(<EmailSections id="one" name="Open day" />);
  await expect.poll(shown).toContain('About Open day');
});
