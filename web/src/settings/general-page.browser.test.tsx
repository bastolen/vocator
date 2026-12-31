import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { expect, onTestFinished, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider } from '@vocator/ui-kit';

import { FormSettingsPage } from './form-settings-page.tsx';
import { GeneralPage } from './general-page.tsx';
import { MailDefaultsPage } from './mail-defaults-page.tsx';
import { NetworkPage } from './network-page.tsx';

const button = (name: string) => page.getByRole('button', { name, exact: true });
const dialog = page.getByRole('dialog');
const reload = vi.fn();

async function open(
  screen: ReactNode,
  { user = {}, change = {} } = {} as { user?: Partial<CurrentUser>; change?: object },
) {
  await page.viewport(1200, 1000);
  const sent = vi.fn<(body: unknown) => void>();
  vi.spyOn(window, 'fetch').mockImplementation(async (url, init) => {
    if (init?.method === 'PUT') {
      sent(JSON.parse(String(init.body)));
    }
    if (String(url).endsWith('/addresses')) {
      return Response.json({
        ...{ version: 0, on: false, source: 'connection', allowed: [], listed: false },
        ...{ address: '192.0.2.1', connection: '192.0.2.1' },
        inEnv: { on: true, source: false, allowed: false },
      });
    }
    const setting = { version: 0, inEnv: false };
    return Response.json({
      timeZone: { ...setting, value: 'UTC' },
      country: { ...setting, value: '' },
      formWebsites: { ...setting, value: 'example.com,school.test' },
      allowedHosts: { ...setting, value: 'erp.internal,*.example.com' },
      unsubscribeLine: { ...setting, value: 'Bye? {{email:unsubscribe_link|Stop}}' },
      showDot: { ...setting, value: 'true' },
      countries: ['NL'],
      ...change,
    });
  });
  const element = document.body.appendChild(document.createElement('div'));
  const root = createRoot(element);
  onTestFinished(() => {
    root.unmount();
    element.remove();
    vi.restoreAllMocks();
  });
  root.render(
    <LanguageProvider>
      <UserContext
        value={{ id: 'u', admin: false, may: () => true, ...user } as unknown as CurrentUser}
      >
        <MemoryRouter>{screen}</MemoryRouter>
      </UserContext>
    </LanguageProvider>,
  );
  return sent;
}

test('shows each setting with its value, and changes one in a dialog', async () => {
  const timeZone = { value: 'Asia/Tokyo', version: 0, inEnv: true };
  const sent = await open(<GeneralPage reload={reload} />, { change: { timeZone } });
  // What is in .env has no button.
  await expect.element(page.getByText('Asia/Tokyo')).toBeVisible();
  await expect.element(page.getByText('TIME_ZONE')).toBeVisible();
  await expect.element(page.getByText('Read-only')).toBeVisible();
  expect(button('Edit Time zone').elements()).toHaveLength(0);

  const edit = button('Edit Default country for phone numbers');
  // With the keyboard, because a click does not give a button the focus in Safari.
  (edit.element() as HTMLElement).focus();
  await userEvent.keyboard('{Enter}');
  await expect
    .element(dialog.getByText(/^For a number without a country code, when/))
    .toBeVisible();
  // Nothing has changed, so there is nothing to send.
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(edit).toHaveFocus();
  expect(sent).not.toHaveBeenCalled();

  await edit.click();
  await dialog.getByRole('button', { name: /^Default country/ }).click();
  await page.getByRole('option', { name: 'Netherlands' }).click();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await vi.waitFor(() =>
    expect(sent).toHaveBeenCalledWith({ country: { value: 'NL', version: 0 } }),
  );
});

test('turns Dot off for everyone', async () => {
  const sent = await open(<GeneralPage reload={reload} />);
  await expect
    .element(page.getByText('On, and people can turn it off for themselves'))
    .toBeVisible();
  await button('Edit Dot').click();
  await dialog.getByRole('switch', { name: 'Show Dot' }).click();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await vi.waitFor(() =>
    expect(sent).toHaveBeenCalledWith({ showDot: { value: 'false', version: 0 } }),
  );
  await vi.waitFor(() => expect(reload).toHaveBeenCalled());
});

test('Dot in .env is read-only', async () => {
  const showDot = { value: 'false', version: 0, inEnv: true };
  await open(<GeneralPage reload={reload} />, { change: { showDot } });
  await expect.element(page.getByText('Off for everyone')).toBeVisible();
  await expect.element(page.getByText('SHOW_DOT')).toBeVisible();
  expect(button('Edit Dot').elements()).toHaveLength(0);
});

test('chooses the websites that may show forms', async () => {
  const sent = await open(<FormSettingsPage />);
  await expect.element(page.getByText('example.com, school.test')).toBeVisible();
  await button('Edit Websites that may show forms').click();
  const save = dialog.getByRole('button', { name: 'Save' });
  await page.getByLabelText('Website 2').fill('not a website');
  await save.click();
  await expect.element(page.getByText('Fill in a website, such as example.com')).toBeVisible();
  expect(sent).not.toHaveBeenCalled();
  await page.getByRole('button', { name: /Remove .*not a website/ }).click();
  await save.click();
  await vi.waitFor(() =>
    expect(sent).toHaveBeenCalledWith({ formWebsites: { value: 'example.com', version: 0 } }),
  );
});

test('the line to unsubscribe needs a link', async () => {
  const user = { may: (key: string) => key.startsWith('general.') };
  const sent = await open(<MailDefaultsPage />, { user });
  await button('Edit Text with the link').click();
  const line = dialog.getByRole('textbox');
  await expect.element(line).toHaveTextContent('Bye? {{email:unsubscribe_link|Stop}}');
  await line.fill('No link');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect.element(page.getByText(/^Put one link in the text/)).toBeVisible();
  expect(sent).not.toHaveBeenCalled();
  await line.fill('Geen zin meer? {{email:unsubscribe_link|Meld je af}}.');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await vi.waitFor(() =>
    expect(sent).toHaveBeenCalledWith({
      unsubscribeLine: {
        ...{ value: 'Geen zin meer? {{email:unsubscribe_link|Meld je af}}.', version: 0 },
      },
    }),
  );
});

test('someone with a role can only read the allowed hosts', async () => {
  await open(<NetworkPage />);
  await expect.element(page.getByText('erp.internal, *.example.com')).toBeVisible();
  expect(button('Edit Allowed hosts').elements()).toHaveLength(0);
  expect(page.getByText('IP addresses').elements()).toHaveLength(0);
});

test('an administrator changes the list of IP addresses, except what is in .env', async () => {
  const sent = await open(<NetworkPage />, { user: { admin: true } });
  await expect.element(page.getByText('IP_LIST', { exact: true })).toBeVisible();
  expect(button('Edit Only let in addresses on the list').elements()).toHaveLength(0);
  await button('Edit Read the address from').click();
  await dialog.getByRole('radio', { name: /^CF-Connecting-IP/ }).click();
  await dialog.getByRole('button', { name: 'Save' }).click();
  const all = { version: 0, on: false, allowed: [] };
  await vi.waitFor(() => expect(sent).toHaveBeenCalledWith({ ...all, source: 'cf-connecting-ip' }));
});

test('an administrator adds and removes allowed hosts, one in each row', async () => {
  const sent = await open(<NetworkPage />, { user: { admin: true } });
  await button('Edit Allowed hosts').click();
  const save = dialog.getByRole('button', { name: 'Save' });
  const rows = page.getByRole('group', { name: 'Allowed hosts' });
  await expect.element(rows.getByLabelText('Host 2')).toHaveValue('*.example.com');
  // With the keyboard: a new row gets the focus, and after removing one the next does.
  await page.getByRole('button', { name: 'Add a host' }).click();
  await expect.element(rows.getByLabelText('Host 3')).toHaveFocus();
  await userEvent.keyboard('10.0.0.0/240');
  await save.click();
  await expect
    .element(page.getByText(/^Fill in a domain, an IP address or a subnet/))
    .toBeVisible();
  expect(sent).not.toHaveBeenCalled();
  await rows.getByLabelText('Host 3').fill('10.0.0.0/24');
  await page.getByRole('button', { name: /Remove .*erp\.internal/ }).click();
  await expect.element(rows.getByLabelText('Host 1')).toHaveFocus();
  await save.click();
  await vi.waitFor(() =>
    expect(sent).toHaveBeenCalledWith({
      allowedHosts: { value: '*.example.com,10.0.0.0/24', version: 0 },
    }),
  );
});

test('only an administrator gets the button that opens the setup again', async () => {
  await open(<GeneralPage reload={reload} />);
  await expect.element(button('Edit Time zone')).toBeVisible();
  expect(page.getByRole('button', { name: 'Open the setup' }).elements()).toHaveLength(0);
});

test('an administrator can open the setup again', async () => {
  await open(<GeneralPage reload={reload} />, { user: { admin: true } });
  await expect.element(page.getByRole('heading', { name: 'Setup guide' })).toBeVisible();
  await expect.element(page.getByRole('button', { name: 'Open the setup' })).toBeVisible();
});
