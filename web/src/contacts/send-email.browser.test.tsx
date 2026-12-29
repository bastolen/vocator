import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider, Toasts } from '@vocator/ui-kit';

import '../style.css';
import type { Json } from '../../../server/src/testing-json.ts';
import { sure } from '../sure.ts';
import { SendEmail } from './send-email.tsx';
import type { OneContact } from './use-contacts.ts';

let stop = () => {};
afterEach(() => stop());

const emails = [
  { id: 'welcome', name: 'Welcome', version: 3 },
  { id: 'draft', name: 'Only a draft', version: null },
];

interface Given {
  answers?: Record<string, () => Response>;
  contact?: Partial<OneContact>;
  canEmail?: boolean;
}

function open({ answers = {}, contact = {}, canEmail = true }: Given = {}) {
  const sent: { url: string; body: Json }[] = [];
  vi.spyOn(window, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    if (init?.method === 'POST') {
      sent.push({ url, body: JSON.parse(String(init.body)) });
    }
    const [, answer] = Object.entries(answers).find(([part]) => url.includes(part)) ?? [];
    if (answer) {
      return answer();
    }
    if (url.includes('/inbox')) {
      return Response.json({ subject: 'Hi Ada', preview: '', hides: true });
    }
    return Response.json(emails);
  });
  const onSent = vi.fn();
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <LanguageProvider>
      <MemoryRouter>
        <UserContext value={{ may: () => true } as unknown as CurrentUser}>
          <SendEmail
            contact={{ id: 'ada', email: 'ada@example.com', ...contact } as OneContact}
            name="Ada"
            canEmail={canEmail}
            onClose={() => {}}
            onSent={onSent}
          />
          <Toasts />
        </UserContext>
      </MemoryRouter>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
    vi.restoreAllMocks();
  };
  return { sent, onSent };
}

const send = () => page.getByRole('button', { name: 'Send now' });
async function choose() {
  await page.getByRole('button', { name: /^Email/ }).click();
  await expect.element(page.getByRole('option', { name: /Welcome/ })).toBeVisible();
  // Nobody can send what was never published.
  expect(page.getByRole('option').elements()).toHaveLength(1);
  await page.getByRole('option', { name: /Welcome/ }).click();
}

test('shows what this person gets before it is sent', async () => {
  const { sent, onSent } = open({
    answers: {
      '/contacts/ada/emails': () => Response.json({ id: '1', status: 'sent', problem: null }),
    },
  });
  await expect.element(send()).toBeDisabled();
  await choose();
  await expect.element(page.getByText('Hi Ada')).toBeVisible();
  await expect.element(page.getByText(/stands for a sensitive field/)).toBeVisible();
  const frame = page.getByTitle('Preview for Ada').element() as HTMLIFrameElement;
  expect(frame.getAttribute('src')).toBe(
    '/auth/api/emails/welcome/preview?version=newest&contact=ada',
  );
  expect(frame.getAttribute('sandbox')).toBe('');
  await send().click();
  await expect.element(page.getByText('The email to Ada is sent')).toBeVisible();
  expect(onSent).toHaveBeenCalledOnce();
  expect(sent).toEqual([
    {
      url: expect.stringContaining('/contacts/ada/emails'),
      body: { email: 'welcome', once: expect.stringMatching(/^[0-9a-f]{32}$/) },
    },
  ]);
});

test('trying again after a lost answer has the same key, so nobody gets it twice', async () => {
  let works = false;
  const { sent } = open({
    answers: {
      '/contacts/ada/emails': () => {
        if (!works) {
          throw new TypeError('Failed to fetch');
        }
        return Response.json({ id: '1', status: 'waiting', problem: 'limit' });
      },
    },
  });
  await choose();
  await send().click();
  await expect.element(page.getByText(/Vocator cannot be reached/)).toBeVisible();
  works = true;
  await send().click();
  await expect.element(page.getByText(/Vocator tries again/)).toBeVisible();
  await expect
    .element(page.getByText('The mail service takes no more emails for now.'))
    .toBeVisible();
  expect(sent).toHaveLength(2);
  expect(sure(sent[0]).body.once).toBe(sure(sent[1]).body.once);
});

test('says why it is not possible', async () => {
  open({ contact: { email: null } });
  await expect.element(page.getByText(/has no email address yet/)).toBeVisible();
  expect(send().elements()).toEqual([]);
  stop();
  open({ canEmail: false });
  await expect.element(page.getByText(/cannot send email yet/)).toBeVisible();
  await expect.element(page.getByRole('link', { name: 'Email settings' })).toBeVisible();
  stop();
  open({ answers: { '/emails': () => Response.json([emails[1]]) } });
  await expect.element(page.getByText('No email is published yet')).toBeVisible();
  await expect.element(send()).toBeDisabled();
});
