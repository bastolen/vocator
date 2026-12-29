import { useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider, Page } from '@vocator/ui-kit';

import type { Block, Content } from '../../../server/src/email-content.ts';
import { Editor } from '../emails/editor.tsx';
import { InPageContext } from '../emails/in-page.ts';
import '../style.css';
import { sure } from '../sure.ts';
import { NewPage } from './new-page.tsx';
import { PagePreview } from './page-preview.tsx';

const user = { may: () => true } as unknown as CurrentUser;

let stop = () => {};
afterEach(() => stop());

async function open(
  screen: ReactNode,
  answer: (path: string, body?: string) => unknown = () => [],
) {
  await page.viewport(1512, 900);
  vi.spyOn(window, 'fetch').mockImplementation(async (path, options) =>
    Response.json(answer(String(path), options?.body as string)),
  );
  const router = createMemoryRouter([{ path: '*', element: screen }]);
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <LanguageProvider>
      <UserContext value={user}>
        <RouterProvider router={router} />
      </UserContext>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
    vi.restoreAllMocks();
  };
  return router;
}

const blocks: Block[] = [
  {
    ...{ id: 'group', type: 'section', style: { background: '#112233' } },
    blocks: [{ id: 'words', type: 'text', lines: [{ text: [{ type: 'text', text: 'Clay' }] }] }],
  },
];
const made = vi.fn<(content: Partial<Content>) => void>();

function Screen({ inPage }: { inPage: boolean }) {
  const [content, setContent] = useState<Content>({
    ...{ format: 3, subject: [], preview: [], blocks },
  });
  return (
    <InPageContext value={inPage}>
      <Page compact title="A page">
        <Editor
          content={content}
          onChange={(change) => {
            made(change);
            setContent({ ...content, ...change });
          }}
          problems={[]}
          say={() => ''}
          direction={inPage ? 'rtl' : undefined}
        />
      </Page>
    </InPageContext>
  );
}
const canvas = () => sure(document.querySelector<HTMLElement>('[data-canvas]'));
const group = () => sure(document.querySelector<HTMLElement>('[data-block="group"]'));

test('a group on a page can have a background as wide as the screen', async () => {
  await open(<Screen inPage />);
  await vi.waitFor(() => expect(group()).toBeTruthy());
  expect(canvas().getAttribute('aria-label')).toBe('Page');
  // Its language decides, and not the words.
  expect(canvas().dir).toBe('rtl');
  group().focus();
  await page.getByRole('switch', { name: 'Full-width background' }).click();
  const { style } = sure(sure(made.mock.lastCall)[0].blocks)[0] as { style?: object };
  expect(style).toEqual({ background: '#112233', width: 'full' });
  const box = sure(group().querySelector<HTMLElement>('.v-section'));
  expect(getComputedStyle(box).borderImageSource).toContain('conic-gradient');
  // A border would be under it.
  expect(page.getByRole('heading', { name: 'Border' }).elements()).toHaveLength(0);
  // Nothing is above the first one.
  expect(getComputedStyle(canvas()).paddingTop).toBe('0px');
});

test('an email does not have that option, and gets no menu either', async () => {
  await open(<Screen inPage={false} />);
  await vi.waitFor(() => expect(group()).toBeTruthy());
  group().focus();
  await expect.element(page.getByText('Background', { exact: true }).first()).toBeVisible();
  expect(page.getByText('Full-width background').elements()).toHaveLength(0);
  await expect.element(page.getByRole('button', { name: 'Divider', exact: true })).toBeVisible();
  expect(page.getByRole('button', { name: 'Menu', exact: true }).elements()).toHaveLength(0);
});

test('a page has a menu, with links to other pages', async () => {
  const pages = [
    { id: '1', name: 'The studio', address: 'studio', isHome: true, published: true },
    { id: '2', name: 'Pottery', address: 'courses/pottery', isHome: false, published: false },
  ];
  await open(<Screen inPage />, (path) =>
    path.endsWith('/pages') ? { pages, publicUrl: 'https://example.com' } : [],
  );
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('button', { name: 'Add a link' }).first().click();
  await page.getByRole('textbox', { name: 'Text', exact: true }).fill('Courses');
  // Nobody can fill in a merge tag on a page, so there is no button for it.
  expect(page.getByRole('button', { name: /merge tag/ }).elements()).toHaveLength(0);
  const choice = page.getByLabelText('Landing page', { exact: true }).first();
  await choice.click();
  await page.getByRole('option', { name: /Pottery.*not published yet/ }).click();
  const links = () =>
    sure(sure(made.mock.lastCall)[0].blocks).flatMap((block) =>
      block.type === 'menu' ? block.links : [],
    );
  expect(links()).toEqual([{ text: 'Courses', link: 'https://example.com/courses/pottery' }]);
  // The home page is on the bare domain.
  await choice.click();
  await page.getByRole('option', { name: /The studio/ }).click();
  expect(sure(links()[0]).link).toBe('https://example.com/');
});

test('people only see the patterns that fit', async () => {
  const pattern = (id: string, limits: object) => ({
    ...{ id, name: id, category: '', synced: true, published: true, changed: false },
    ...{ hasSynced: false, types: ['text'], onlyPages: false, onlyEmails: false, ...limits },
  });
  const patterns = [
    pattern('With a menu', { onlyPages: true }),
    pattern('With a field', { onlyEmails: true }),
    pattern('For both', {}),
  ];
  const shown = async (inPage: boolean) => {
    await open(<Screen inPage={inPage} />, (path) => (path.endsWith('/patterns') ? patterns : []));
    await page.getByRole('tab', { name: 'Patterns' }).click();
    await expect.element(page.getByRole('button', { name: /For both/ })).toBeVisible();
    const names = page.getByRole('button', { name: /^With/ }).elements();
    const text = names.map((name) => name.textContent);
    stop();
    return text;
  };
  expect(await shown(true)).toEqual([expect.stringContaining('With a menu')]);
  expect(await shown(false)).toEqual([expect.stringContaining('With a field')]);
});

test('the address follows the name, until someone writes one', async () => {
  const sent: unknown[] = [];
  const router = await open(<NewPage asPage />, (_path, body) => {
    if (body) {
      sent.push(JSON.parse(body));
    }
    return { id: 'new' };
  });
  const [name, address] = [page.getByLabelText('Name'), page.getByLabelText('Address')];
  await name.fill('Café & bar');
  await expect.element(address).toHaveValue('cafe-bar');
  await address.fill('Media/Our Bar');
  await expect.element(address).toHaveValue('media/our-bar');
  await expect.element(page.getByText(/^Vocator uses this address itself/)).toBeVisible();
  await address.fill('bar');
  await name.fill('Another name');
  await expect.element(address).toHaveValue('bar');
  await page.getByRole('button', { name: 'Make landing page' }).click();
  await vi.waitFor(() => expect(router.state.location.pathname).toBe('/pages/new'));
  expect(sent).toEqual([{ name: 'Another name', address: 'bar', language: 'en' }]);
});

test('a page can have a form, and an email cannot', async () => {
  const forms = [
    { id: 'f1', name: 'Sign up', published: true },
    { id: 'f2', name: 'Newsletter', published: false },
  ];
  await open(<Screen inPage />, (path) => (path.endsWith('/forms') ? forms : []));
  await page.getByRole('button', { name: 'Form', exact: true }).click();
  await page.getByRole('button', { name: 'Choose a form' }).first().click();
  await page.getByRole('option', { name: /Newsletter.*not published yet/ }).click();
  const chosen = () =>
    sure(sure(made.mock.lastCall)[0].blocks).flatMap((block) =>
      block.type === 'form' ? [block.form] : [],
    );
  expect(chosen()).toEqual(['f2']);
  await expect
    .element(page.getByText(/Newsletter.*is not published yet, so visitors/))
    .toBeVisible();
});

test('the preview shows a page as a contact gets it', async () => {
  const people = { contacts: [{ id: 'ada', firstName: 'Ada', lastName: 'Bakker' }] };
  const preview = (
    <PagePreview
      {...{ id: 'one', name: 'Courses', revision: 'r1', published: false, which: 'draft' }}
      onWhich={() => {}}
    >
      A draft
    </PagePreview>
  );
  await open(preview, () => people);
  const address = () => document.querySelector('iframe')?.getAttribute('src');
  await expect.poll(address).toBe('/auth/api/pages/one/preview?revision=r1');
  await page.getByRole('combobox', { name: 'Shown to' }).click();
  await page.getByRole('option', { name: 'A contact who comes from an email' }).click();
  // Until someone chose a contact, it is the page for everyone.
  expect(address()).toBe('/auth/api/pages/one/preview?revision=r1');
  await page.getByText('Find a contact').click();
  await page.getByRole('combobox', { name: /search/i }).fill('ada');
  await page.getByRole('option', { name: /Ada/ }).click();
  await expect.poll(address).toBe('/auth/api/pages/one/preview?revision=r1&contact=ada');
});
