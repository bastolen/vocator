import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { LanguageProvider } from '@vocator/ui-kit';

import type { RuleGroup } from '../../../server/src/rules.ts';
import { readFilter, useListAddress } from '../list-address.ts';
import '../style.css';
import { Filter } from './filter.tsx';

const may = vi.hoisted(() => vi.fn((_: string) => true));
vi.mock('@vocator/plugin-kit/screen', async (original) => ({
  ...(await original<object>()),
  useUser: () => ({ may }),
  useApi: () => ({
    state: 'ready',
    data: {
      subjects: [
        {
          ...{ on: 'contact:city', kind: 'text', title: 'City' },
          ...{ titles: {}, options: [], sensitive: false },
        },
      ],
      ...{ tags: [], owners: [], segments: [] },
    },
  }),
}));

const city: RuleGroup = {
  match: 'all',
  rules: [{ on: 'contact:city', is: 'is', value: 'Utrecht' }],
};
let hash = '';
let stop = () => {};
afterEach(() => stop());

function Screen() {
  const { filter, changeFilter } = useListAddress();
  hash = useLocation().hash;
  const clear = () => changeFilter({ match: 'all', rules: [] });
  return <Filter id="filter" filter={filter} onChange={changeFilter} onClear={clear} />;
}

function open(filter?: RuleGroup) {
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  const start = filter ? `/#${new URLSearchParams({ filter: JSON.stringify(filter) })}` : '/';
  root.render(
    <LanguageProvider>
      <MemoryRouter initialEntries={[start]}>
        <Screen />
      </MemoryRouter>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
  };
}

const button = (name: string) => page.getByRole('button', { name, exact: true });

test('the list changes when someone asks for it, and the focus stays on the button', async () => {
  open(city);
  await page.getByRole('textbox').fill('Breda');
  expect(readFilter(hash)).toEqual(city);
  // With the keyboard, because a click does not give a button the focus in Safari.
  (button('Show contacts').element() as HTMLElement).focus();
  await userEvent.keyboard('{Enter}');
  await vi.waitFor(() => expect(readFilter(hash)?.rules).toMatchObject([{ value: 'Breda' }]));
  await expect.element(button('Show contacts')).toHaveFocus();
});

test('a rule that is not finished does not filter', async () => {
  open();
  await button('Add a rule').click();
  await button('Show contacts').click();
  await expect.element(page.getByRole('alert')).toBeVisible();
  expect(hash).toBe('');
});

test('clearing takes away the rules', async () => {
  open(city);
  await button('Clear filter').click();
  await vi.waitFor(() => expect(hash).toBe(''));
  await expect.element(page.getByRole('textbox')).not.toBeInTheDocument();
});

test('only who may change segments can save the filter as one', async () => {
  may.mockImplementation((permission) => permission !== 'segments.edit');
  open(city);
  await expect.element(button('Show contacts')).toBeVisible();
  await expect.element(button('Save as segment')).not.toBeInTheDocument();
});
