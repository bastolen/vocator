import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider, Toasts } from '@vocator/ui-kit';

import type { FieldGroup } from '../../../server/src/contact-field-groups.ts';
import '../style.css';
import { sure } from '../sure.ts';
import { FieldsPage } from './fields-page.tsx';

const user = { may: () => true } as unknown as CurrentUser;
const field = (name: string, title: string, groupId: string) => ({
  ...{ id: name, name, title, groupId, type: 'text', description: '', options: [] },
  ...{ required: false, isUnique: false, sensitive: false, searchable: false },
});
const fields = [field('city', 'City', 'a'), field('level', 'Level', 'b')];
let groups: FieldGroup[];
let saved: string[] = [];
let refuses = false;
let stop = () => {};
afterEach(() => stop());

const short = (some: { id: string; fields: string[] }[]) =>
  some.map(({ id, fields }) => [id, ...fields].join(' ')).join(', ');

async function open() {
  await page.viewport(1100, 800);
  groups = [
    { id: 'a', title: '', fields: ['email', 'city'] },
    { id: 'b', title: 'Course', fields: ['level'] },
  ];
  saved = [];
  refuses = false;
  vi.spyOn(window, 'fetch').mockImplementation(async (url, options) => {
    if (String(url).endsWith('/layout')) {
      const { groups: next } = JSON.parse(options?.body as string);
      if (refuses) {
        return Response.json({ code: 'no-field-group' }, { status: 404 });
      }
      saved.push(short(next));
      groups = groups
        .map((group) => ({ ...group, ...next.find(({ id }: FieldGroup) => id === group.id) }))
        .sort((one, two) => {
          const place = (id: string) => next.findIndex((group: FieldGroup) => group.id === id);
          return place(one.id) - place(two.id);
        });
      return Response.json({});
    }
    return Response.json({ fields, groups, deleted: [], daysToRestore: 30 });
  });
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <LanguageProvider>
      <MemoryRouter>
        <UserContext value={user}>
          <FieldsPage />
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
  await expect.element(page.getByRole('heading', { name: /Course/ })).toBeVisible();
}

const layout = () =>
  [...document.querySelectorAll('[data-group]')]
    .map((group) =>
      [
        group.getAttribute('data-group'),
        ...[...group.querySelectorAll('[data-field]')].map((one) => one.getAttribute('data-field')),
      ].join(' '),
    )
    .join(', ');
const start = 'a email city, b level';
// With the marks around it for the reading direction.
const handle = (title: string) => page.getByRole('button', { name: `Move \u2068${title}\u2069` });

/** Holds the first and moves it over the second, a bit below the middle. */
function drag(from: string, to: string) {
  const middle = (selector: string) => {
    const { left, top, width, height } = sure(
      document.querySelector(selector),
    ).getBoundingClientRect();
    return { clientX: left + width / 2, clientY: top + height / 2 + 4 };
  };
  const element = sure(document.querySelector(from));
  const send = (type: string, at: object) =>
    element.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, ...at }));
  send('pointerdown', middle(from));
  send('pointermove', middle(to));
  return () => send('pointerup', middle(to));
}

test('dragging a field to another group saves it there', async () => {
  await open();
  const drop = drag('[data-handle="city"]', '[data-field="level"]');
  expect(layout()).toBe(start);
  drop();
  await expect.poll(layout).toBe('a email, b level city');
  expect(saved).toEqual(['a email, b level city']);
});

test('a group moves with everything in it', async () => {
  await open();
  drag('[data-handle="a"]', '[data-group="b"]')();
  await expect.poll(layout).toBe('b level, a email city');
  expect(saved).toEqual(['b level, a email city']);
});

test('Escape puts back what someone drags', async () => {
  await open();
  const drop = drag('[data-handle="city"]', '[data-field="level"]');
  await userEvent.keyboard('{Escape}');
  drop();
  expect(layout()).toBe(start);
  expect(saved).toEqual([]);
});

test('with the keyboard a field goes to another group, and it is read aloud', async () => {
  await open();
  const status = page.getByRole('status').first();
  const city = handle('City');
  (city.element() as HTMLElement).focus();
  await userEvent.keyboard('{Enter}');
  await expect.element(status).toMatchTextContent(/City\W+picked up/);
  await userEvent.keyboard('{ArrowDown}');
  await expect.poll(layout).toBe('a email, b city level');
  await expect.element(status).toMatchTextContent(/City\W+is now number 1 in\W+Course/);
  // It is another element there, and the next key has to reach it.
  await expect.element(handle('City')).toHaveFocus();
  await userEvent.keyboard('{ArrowDown}');
  await expect.poll(layout).toBe('a email, b level city');
  expect(saved).toEqual([]);
  await userEvent.keyboard('{Enter}');
  await expect.poll(() => saved).toEqual(['a email, b level city']);
});

test('Escape on the keyboard puts it back too', async () => {
  await open();
  (handle('City').element() as HTMLElement).focus();
  await userEvent.keyboard('{Enter}{ArrowDown}');
  await expect.poll(layout).toBe('a email, b city level');
  await userEvent.keyboard('{Escape}');
  await expect.poll(layout).toBe(start);
  await expect.element(handle('City')).toHaveFocus();
  expect(saved).toEqual([]);
});

test('a second group cannot have the name of the first one, which is only on the screen', async () => {
  await open();
  await page.getByRole('button', { name: 'New group' }).click();
  await page.getByRole('dialog').getByRole('textbox').fill('details');
  await page.getByRole('button', { name: 'Add group' }).click();
  await expect.element(page.getByText('There is already a group with this name.')).toBeVisible();
});

test('when saving fails, everything is back in its place', async () => {
  await open();
  refuses = true;
  drag('[data-handle="city"]', '[data-field="level"]')();
  await expect.element(page.getByText('This group does not exist any more.')).toBeVisible();
  await expect.poll(layout).toBe(start);
});
