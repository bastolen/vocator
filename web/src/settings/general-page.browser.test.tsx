import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { expect, onTestFinished, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider } from '@vocator/ui-kit';

import { GeneralPage } from './general-page.tsx';

async function open(user: Partial<CurrentUser> = {}) {
  await page.viewport(1200, 1000);
  const sent = vi.fn<(body: unknown) => void>();
  vi.spyOn(window, 'fetch').mockImplementation(async (_url, init) => {
    if (init?.method === 'PUT') {
      sent(JSON.parse(String(init.body)));
    }
    const setting = { version: 0, inEnv: false };
    return Response.json({
      timeZone: { ...setting, value: 'UTC' },
      country: { ...setting, value: '' },
      formWebsites: { ...setting, value: 'example.com,school.test' },
      allowedHosts: { ...setting, value: 'erp.internal,*.example.com' },
      unsubscribeEn: { ...setting, value: 'Bye? [Stop]' },
      unsubscribeNl: { ...setting, value: 'Dag? [Stop]' },
      countries: ['NL'],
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
      <UserContext value={{ id: 'u', may: () => true, ...user } as unknown as CurrentUser}>
        <MemoryRouter>
          <GeneralPage />
        </MemoryRouter>
      </UserContext>
    </LanguageProvider>,
  );
  return sent;
}

test('chooses the websites that may show forms', async () => {
  const sent = await open();
  const save = page.getByRole('button', { name: 'Save' });
  await expect.element(page.getByLabelText('Website 1')).toHaveValue('example.com');
  await page.getByLabelText('Website 2').fill('not a website');
  await save.click();
  await expect.element(page.getByText('Fill in a website, such as example.com')).toBeVisible();
  expect(sent).not.toHaveBeenCalled();

  await page.getByRole('button', { name: /Remove .*not a website/ }).click();
  await save.click();
  await vi.waitFor(() =>
    expect(sent).toHaveBeenCalledWith({ formWebsites: { value: 'example.com', version: 0 } }),
  );

  const line = page.getByLabelText('Line to unsubscribe in Dutch');
  await userEvent.fill(line, 'No link');
  await userEvent.click(page.getByRole('button', { name: 'Save' }));
  await expect.element(page.getByText(/^Put one link between/)).toBeVisible();
  expect(sent).toHaveBeenCalledOnce();
  // Someone with a role can only read this one.
  await expect.element(page.getByText('erp.internal, *.example.com')).toBeVisible();
  expect(page.getByRole('button', { name: 'Add a host' }).elements()).toHaveLength(0);
});

test('an administrator adds and removes allowed hosts, one in each row', async () => {
  const sent = await open({ admin: true });
  const save = page.getByRole('button', { name: 'Save' });
  const rows = page.getByRole('group', { name: 'Allowed hosts' });
  await expect.element(rows.getByLabelText('Host 2')).toHaveValue('*.example.com');
  await expect.element(save).toBeDisabled();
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
