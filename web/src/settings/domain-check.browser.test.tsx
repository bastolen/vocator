import { createRoot } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider } from '@vocator/ui-kit';

import '../style.css';
import { DomainCheck } from './domain-check.tsx';

let stop = () => {};
afterEach(() => stop());

const spf = { part: 'spf', state: 'good', found: 'v=spf1 mx ~all', name: 'a.example', seen: '1' };
const dkim = { part: 'dkim', state: 'unknown', why: 'no-name', seen: '2' };
const record = { type: 'TXT', name: '_dmarc.a.example', value: 'v=DMARC1; p=reject' };
const dmarc = { part: 'dmarc', state: 'wrong', why: 'missing', records: [record], seen: '3' };

function open({ change = {}, may = true }: { change?: object; may?: boolean } = {}) {
  const sent: [string, unknown][] = [];
  let dismissed = false;
  vi.spyOn(window, 'fetch').mockImplementation(async (url, init) => {
    if (init?.method && init.method !== 'GET') {
      const body = JSON.parse(String(init.body));
      sent.push([String(url), body]);
      if (body.name === 'wrong!') {
        return Response.json({ error: 'No', code: 'bad-dkim-name' }, { status: 400 });
      }
      dismissed = body.dismissed ?? dismissed;
      return Response.json({});
    }
    const parts = [spf, dkim, { ...dmarc, dismissed }];
    const check = { domain: 'a.example', checkedAt: '2027-01-12T10:00:00.000Z', parts };
    const dkimName = { name: '', inEnv: false };
    return Response.json({ check: { ...check, dkimName, ...change } });
  });
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <LanguageProvider>
      <UserContext value={{ id: 'u', may: () => may } as unknown as CurrentUser}>
        <DomainCheck sender="env" />
      </UserContext>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
    vi.restoreAllMocks();
  };
  return sent;
}
const button = (name: string) => page.getByRole('button', { name, exact: true });

test('shows what is right, what to add, and what a strict DMARC also stops', async () => {
  open();
  await expect
    .element(page.getByText(/^There is a record\. Only your mail provider/))
    .toBeVisible();
  await expect.element(page.getByText('v=DMARC1; p=reject')).toBeVisible();
  await expect.element(page.getByText(/^This also stops other emails/)).toBeVisible();
  await page.getByText('Show the record that is there').click();
  await expect.element(page.getByText('v=spf1 mx ~all')).toBeVisible();
});

test('dismisses a warning, and brings it back', async () => {
  const sent = open();
  await button('Dismiss the warning about DMARC').click();
  await expect.element(page.getByText(/^This warning is dismissed for everyone/)).toBeVisible();
  expect(page.getByText('v=DMARC1; p=reject').elements()).toHaveLength(0);
  await button('Show the warning about DMARC again').click();
  await expect.element(page.getByText('v=DMARC1; p=reject')).toBeVisible();
  const about = { sender: 'env', part: 'dmarc', seen: '3' };
  expect(sent).toEqual([
    ['/auth/api/mail/domain/dismissed', { ...about, dismissed: true }],
    ['/auth/api/mail/domain/dismissed', { ...about, dismissed: false }],
  ]);
});

test('asks for the name of the DKIM record, and says when it is not one', async () => {
  const sent = open();
  const field = page.getByLabelText('Name of the DKIM record');
  await field.fill('wrong!');
  await button('Save').click();
  await expect.element(page.getByText(/^This is not the name of a DNS record/)).toBeVisible();
  await field.fill('mail._domainkey.a.example');
  await button('Save').click();
  await expect
    .poll(() => sent.at(-1))
    .toEqual([
      '/auth/api/mail/domain/dkim',
      { sender: 'env', name: 'mail._domainkey.a.example', was: '' },
    ]);
});

test('who may only look can check again, and change nothing', async () => {
  const sent = open({ may: false });
  await button('Check again').click();
  await expect.poll(() => sent).toEqual([['/auth/api/mail/domain', { sender: 'env' }]]);
  expect(button('Dismiss the warning about DMARC').elements()).toHaveLength(0);
  expect(page.getByLabelText('Name of the DKIM record').elements()).toHaveLength(0);
  stop();
  open({ change: { dkimName: { name: 's1', inEnv: true } } });
  await expect.element(page.getByText(/MAIL_DKIM_RECORD/)).toBeVisible();
});
