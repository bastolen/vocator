import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { LanguageProvider, Toasts } from '@vocator/ui-kit';

import '../style.css';
import { sure } from '../sure.ts';
import { Contactable, StoppedNotice } from './contactable.tsx';
import type { OneContact } from './use-contacts.ts';

let stop = () => {};
afterEach(() => stop());

const nothing = {
  ...{ id: 'ada', mayEdit: true, unsubscribedAt: null, unsubscribedReason: null },
  ...{ unsubscribedWith: null, blockedAt: null, blockedReason: null },
  ...{ unsubscribedCause: null, bouncedAt: null, bouncedReason: null },
};

function open(change: Partial<OneContact> = {}) {
  const sent: { url: string; body: unknown }[] = [];
  vi.spyOn(window, 'fetch').mockImplementation(async (url, init) => {
    sent.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    return Response.json({});
  });
  const reload = vi.fn();
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <LanguageProvider>
      <MemoryRouter>
        <StoppedNotice contact={{ ...nothing, ...change } as OneContact} />
        <Contactable contact={{ ...nothing, ...change } as OneContact} name="Ada" reload={reload} />
        <Toasts />
      </MemoryRouter>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
    vi.restoreAllMocks();
  };
  return { sent, reload };
}
const button = (name: string) => page.getByRole('button', { name });
/** Without the button that closes a message. */
const buttons = () =>
  page
    .getByRole('button')
    .elements()
    .map((one) => one.textContent)
    .filter((name) => /contact|ubscribe/.test(name));
const inDialog = (name: string) => page.getByRole('dialog').getByRole('button', { name });

test('someone can be unsubscribed without a reason', async () => {
  const { sent, reload } = open();
  await expect.element(page.getByText('Gets all emails')).toBeVisible();
  await button('Unsubscribe').click();
  await inDialog('Unsubscribe').click();
  await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
  expect(sent).toEqual([
    {
      url: expect.stringContaining('/contacts/ada/contactable'),
      body: { way: 'unsubscribed', reason: '' },
    },
  ]);
});

test('subscribing someone again needs a reason', async () => {
  const { sent, reload } = open({
    ...{ unsubscribedAt: '2026-12-01T12:00:00Z', unsubscribedReason: 'Too many' },
    unsubscribedWith: 'Autumn',
  });
  await expect.element(page.getByText(/2026, with the email .Autumn/)).toBeVisible();
  await expect.element(page.getByText('Too many')).toBeVisible();
  await button('Subscribe again').click();
  await inDialog('Subscribe again').click();
  await expect.element(page.getByText('Fill in a reason.')).toBeVisible();
  expect(sent).toEqual([]);
  await page.getByRole('dialog').getByRole('textbox').fill('Asked by phone');
  await inDialog('Subscribe again').click();
  await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
  expect(sure(sent[0]).body).toEqual({ way: 'subscribed', reason: 'Asked by phone' });
});

test('a blocked contact can only be allowed again, by who may edit', async () => {
  open({ blockedAt: '2026-12-01T12:00:00Z', blockedReason: 'Legal case' });
  await expect.element(page.getByText('Gets no email at all.')).toBeVisible();
  await expect.element(button('Allow contact again')).toBeVisible();
  expect(buttons()).toEqual(['Allow contact again']);
  stop();
  open({ mayEdit: false });
  await expect.element(page.getByText('Gets all emails')).toBeVisible();
  expect(buttons()).toEqual([]);
});

test('the page says why Vocator stopped the emails by itself', async () => {
  const at = '2027-01-12T10:00:00.000Z';
  open({
    ...{ unsubscribedAt: at, unsubscribedCause: 'bounce', unsubscribedWith: 'News' },
    ...{ bouncedAt: at, bouncedReason: 'no-mailbox' },
  });
  const title = 'Unsubscribed, because this address does not exist.';
  await expect.element(page.getByText(title)).toBeVisible();
  await expect.element(page.getByText(/News.\. Service emails stopped too/)).toBeVisible();
  await expect.element(page.getByText(/^Gets no email, because/)).toBeVisible();
  expect(buttons()).toEqual(['Subscribe again', 'Do not contact']);
  stop();
  open({ unsubscribedAt: at, unsubscribedCause: 'spam', unsubscribedWith: 'News' });
  await expect.element(page.getByText(/They still get service emails/)).toBeVisible();
  await expect.element(page.getByText('Gets service emails, but no marketing.')).toBeVisible();
  stop();
  // They did this themselves, so there is no warning.
  open({ unsubscribedAt: at, unsubscribedWith: 'News' });
  await expect.element(page.getByText('Unsubscribed')).toBeVisible();
  expect(page.getByText(/because/).elements()).toHaveLength(0);
});
