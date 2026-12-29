import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { expect, onTestFinished, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider } from '@vocator/ui-kit';

import { TrackingPage } from './tracking-page.tsx';

async function open({ user = {}, data = {} }: { user?: Partial<CurrentUser>; data?: object } = {}) {
  await page.viewport(1200, 1000);
  const sent = vi.fn<(body: unknown) => void>();
  vi.spyOn(window, 'fetch').mockImplementation(async (url, init) => {
    if (init?.method === 'PUT') {
      sent(JSON.parse(String(init.body)));
    }
    if (String(url).includes('/views')) {
      return Response.json({
        days: [{ day: '2027-01-08', views: 1200 }],
        pages: [
          { id: 'a', website: 'example.com', address: '/pots', title: 'Pottery', views: 1199 },
          { id: 'b', website: 'example.com', address: '/', title: '', views: 1 },
        ],
      });
    }
    const setting = { version: 0, inEnv: false };
    return Response.json({
      on: { ...setting, value: 'on' },
      websites: { ...setting, value: 'example.com, school.test' },
      ownViews: { ...setting, value: 'school.test' },
      mode: { ...setting, value: 'count' },
      perAddress: { ...setting, value: '1200' },
      perVisitor: { ...setting, value: '120' },
      visitDays: { ...setting, value: '730' },
      visitorDays: { ...setting, value: '90' },
      ...{ bottom: { ...setting, value: 'on' }, links: { ...setting, value: 'on' } },
      ...{ downloads: { ...setting, value: 'off' }, searches: { ...setting, value: 'on' } },
      searchWords: { ...setting, value: 'off' },
      pages: {
        ...{ publicUrl: 'https://vocator.example.com', isApart: false },
        address: { ...setting, value: '' },
        tagCode: { ...setting, value: '' },
      },
      script: 'https://vocator.example.com/vo.js',
      seen: [
        { website: 'example.com', lastViewAt: new Date().toISOString(), working: true },
        { website: 'old.example.com', lastViewAt: '2026-01-08T12:00:00Z', working: false },
      ],
      ...data,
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
          <TrackingPage />
        </MemoryRouter>
      </UserContext>
    </LanguageProvider>,
  );
  return sent;
}

test('shows the code, the websites that work and the most viewed pages', async () => {
  await open();
  await expect
    .element(page.getByText(/<script async src="https:\/\/vocator\.example\.com\/vo\.js">/))
    .toBeVisible();
  await expect.element(page.getByText('old.example.com')).toBeVisible();
  expect(page.getByText('Working').elements()).toHaveLength(1);
  await expect.element(page.getByText('1,199 views')).toBeVisible();
  await expect.element(page.getByText('1 view', { exact: true })).toBeVisible();
  // Only administrators may know about these.
  expect(page.getByText('IP addresses to leave out').elements()).toHaveLength(0);
});

const edit = (name: string) => page.getByRole('button', { name: `Edit ${name}` }).click();
const save = page.getByRole('button', { name: 'Save' });

test('says what is wrong, and saves only the setting that changed', async () => {
  const sent = await open({ data: { ignored: { version: 3, inEnv: false, value: '' } } });
  await edit('IP addresses to leave out');
  await page.getByRole('button', { name: 'Add an IP address' }).click();
  await userEvent.keyboard('192.0.2.300');
  await save.click();
  await expect.element(page.getByText(/^This is not an IP address/)).toBeVisible();
  expect(sent).not.toHaveBeenCalled();
  await page.getByLabelText('IP address 1', { exact: true }).fill('192.0.2.0/24');
  await save.click();
  await vi.waitFor(() =>
    expect(sent).toHaveBeenCalledWith({ ignored: { value: '192.0.2.0/24', version: 3 } }),
  );
  await expect.element(save).not.toBeInTheDocument();

  await edit('Most views per minute from one IP address');
  const most = page.getByRole('textbox', { name: 'Most views per minute from one IP address' });
  await most.fill('5');
  await save.click();
  await expect.element(page.getByText('Fill in a number from 10 to 1,000,000.')).toBeVisible();
  expect(sent).toHaveBeenCalledOnce();
  await most.fill('600');
  await save.click();
  await vi.waitFor(() =>
    expect(sent).toHaveBeenLastCalledWith({ perAddress: { value: '600', version: 0 } }),
  );
});

test('each website can count page views automatically or not', async () => {
  const sent = await open();
  await expect.element(page.getByText('Not on school.test')).toBeVisible();
  await edit('Count page views automatically');
  await page.getByRole('switch', { name: 'example.com' }).click();
  await save.click();
  await vi.waitFor(() =>
    expect(sent).toHaveBeenCalledWith({
      ownViews: { value: 'school.test, example.com', version: 0 },
    }),
  );
});

test('a website that goes takes its choice about page views along', async () => {
  const sent = await open();
  await edit('Websites');
  await page.getByRole('button', { name: /Remove .*school\.test/ }).click();
  await save.click();
  await vi.waitFor(() =>
    expect(sent).toHaveBeenCalledWith({
      websites: { value: 'example.com', version: 0 },
      ownViews: { value: '', version: 0 },
    }),
  );
});

test('without the right to edit, and with .env, everything can only be read', async () => {
  await open({
    user: { may: (permission) => permission !== 'general.edit' },
    data: { on: { value: 'off', version: 0, inEnv: true } },
  });
  await expect.element(page.getByText('TRACKING', { exact: true })).toBeVisible();
  await expect
    .element(page.getByText('Website tracking is off, so nothing counts yet.'))
    .toBeVisible();
  await expect.element(page.getByText('Count right away')).toBeVisible();
  expect(page.getByRole('button', { name: /^Edit/ }).elements()).toHaveLength(0);
});

test('warns about following everyone', async () => {
  const sent = await open();
  const warning = page.getByText('In the EU, you have to ask people first');
  await edit('When a page opens');
  await expect.element(page.getByRole('radio', { name: /^Follow everyone/ })).toBeVisible();
  expect(warning.elements()).toHaveLength(0);
  await page.getByRole('radio', { name: /^Follow everyone/ }).click();
  await expect.element(warning).toBeVisible();
  await save.click();
  await vi.waitFor(() =>
    expect(sent).toHaveBeenCalledWith({ mode: { value: 'follow', version: 0 } }),
  );
});

test('chooses what the script notices, except what is in .env', async () => {
  const sent = await open({ data: { links: { value: 'off', version: 0, inEnv: true } } });
  const now = 'Scrolling to the bottom, Searches on your websites';
  await expect.element(page.getByText(now)).toBeVisible();
  await edit('What the script notices');
  await expect.element(page.getByText(/This comes from TRACKING_LINKS in/)).toBeVisible();
  expect(page.getByRole('switch', { name: 'Links to other websites' }).elements()).toEqual([]);
  await page.getByRole('switch', { name: 'Downloads' }).click();
  await page.getByRole('switch', { name: 'Searches on your websites' }).click();
  await expect
    .element(page.getByRole('switch', { name: 'What people search for' }))
    .not.toBeInTheDocument();
  await save.click();
  await vi.waitFor(() =>
    expect(sent).toHaveBeenCalledWith({
      downloads: { value: 'on', version: 0 },
      searches: { value: 'off', version: 0 },
    }),
  );
});

test('an administrator makes a key, copies it once and can delete it', async () => {
  await open({ data: { key: { isThere: true, inEnv: false } } });
  const answers = vi.mocked(window.fetch).getMockImplementation();
  const asked = vi.fn<(method?: string) => void>();
  vi.mocked(window.fetch).mockImplementation(async (url, init) => {
    if (String(url).endsWith('/tracking/key')) {
      asked(init?.method);
      return Response.json(init?.method === 'POST' ? { key: 'secret-key' } : {});
    }
    return answers?.(url, init) ?? Response.json({});
  });
  await page.getByRole('button', { name: 'New key' }).click();
  await expect.element(page.getByRole('heading', { name: 'Make a new key?' })).toBeVisible();
  expect(asked).not.toHaveBeenCalled();
  await page.getByRole('button', { name: 'Make a key' }).click();
  await expect.element(page.getByText('secret-key')).toBeVisible();
  await page.getByRole('button', { name: 'I have copied the key' }).click();
  await expect.element(page.getByText('secret-key')).not.toBeInTheDocument();
  await page.getByRole('button', { name: 'Delete key' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete key' }).click();
  await vi.waitFor(() => expect(asked.mock.calls).toEqual([['POST'], ['DELETE']]));
});

test('without being an administrator there is nothing about the key', async () => {
  await open();
  await expect.element(page.getByText('Seen on')).toBeVisible();
  expect(page.getByText('Signed-in customers').elements()).toHaveLength(0);
});

test('the tag manager waits until landing pages have an address of their own', async () => {
  const sent = await open({ user: { admin: true } });
  await expect.element(page.getByText(/^A tag manager needs that address first/)).toBeVisible();
  expect(page.getByRole('button', { name: 'Edit Code of your tag manager' }).elements()).toEqual(
    [],
  );
  await edit('Address of landing pages');
  const field = page.getByRole('textbox', { name: 'Address of landing pages' });
  await field.fill('vocator.example.com');
  await save.click();
  await expect.element(page.getByText(/domain where people sign in to Vocator/)).toBeVisible();
  await field.fill('pages.example.com/');
  await save.click();
  await vi.waitFor(() =>
    expect(sent).toHaveBeenCalledWith({ value: 'https://pages.example.com', version: 0 }),
  );
});

test('an administrator pastes the code of a tag manager', async () => {
  const setting = { version: 2, inEnv: false };
  const pages = {
    ...{ publicUrl: 'https://vocator.example.com', isApart: true },
    address: { ...setting, value: 'https://pages.example.com' },
    tagCode: { ...setting, value: '' },
  };
  const sent = await open({ user: { admin: true }, data: { pages } });
  await edit('Code of your tag manager');
  const field = page.getByRole('textbox', { name: 'Code of your tag manager' });
  await field.fill('<script>a</script><noscript>b</noscript>');
  await save.click();
  await expect.element(page.getByText(/Leave out the part with <noscript>/)).toBeVisible();
  await field.fill('<script>a</script>');
  await save.click();
  await vi.waitFor(() =>
    expect(sent).toHaveBeenCalledWith({ value: '<script>a</script>', version: 2 }),
  );
});

test('without being an administrator, the address of landing pages is only to read', async () => {
  await open();
  await expect
    .element(page.getByText('https://vocator.example.com', { exact: true }))
    .toBeVisible();
  expect(
    page.getByRole('button', { name: 'Edit Address of landing pages' }).elements(),
  ).toHaveLength(0);
});
