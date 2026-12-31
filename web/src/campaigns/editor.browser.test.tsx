import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider, Toasts } from '@vocator/ui-kit';

import type {
  CampaignContent,
  CampaignStart,
  CampaignStep,
} from '../../../server/src/campaign-content.ts';
import type { CampaignChoices } from '../../../server/src/campaigns.ts';
import '../style.css';
import type { Json } from '../../../server/src/testing-json.ts';
import { noCategories } from '../categories/testing.ts';
import { sure } from '../sure.ts';
import { CampaignPage } from './campaign-page.tsx';
import { CampaignsPage } from './campaigns-page.tsx';

let stop = () => {};
let saved: CampaignContent | undefined;
let copies: unknown[] = [];
/** What went to the server to put it live or to stop it. */
let asked: unknown[] = [];
beforeEach(() => {
  localStorage.clear();
  saved = undefined;
  copies = [];
  asked = [];
});
afterEach(() => stop());

const day = { for: 'period', amount: 1, unit: 'days' };
const donor = '01939d3e-0000-7000-8000-000000000001';
const choices: CampaignChoices = {
  emails: [
    { id: 'hello', name: 'Your brochure', published: true },
    { id: 'later', name: 'Meet your teacher', published: false },
  ],
  forms: [
    {
      ...{ id: 'brochure', name: 'Request a brochure', published: true },
      fields: [{ id: 'entry:start', title: 'First lesson', type: 'date' }],
      subjects: [
        {
          ...{ on: 'entry:start', kind: 'date', title: 'First lesson', titles: {}, options: [] },
          ...{ sensitive: false, comparable: true },
        },
      ],
    },
  ],
  segments: [{ id: 'newsletter', name: 'Newsletter', people: 3, broken: false }],
  scores: [{ id: donor, name: 'Donor' }],
  campaigns: [{ id: 'summer', name: 'Summer school' }],
  users: [
    { id: 'bo', name: 'Bo' },
    { id: 'mila', name: 'Mila' },
  ],
  tags: ['Pupil'],
  starts: [
    {
      ...{ id: 'shop:ordered', title: 'Someone orders', titles: { nl: 'Iemand bestelt' } },
      plugin: { title: 'Shop', titles: {} },
      fields: [{ id: 'start:delivery', title: 'Delivery', titles: {}, type: 'date' }],
      subjects: [],
    },
  ],
  contact: [{ id: 'contact:birthdate', title: 'Birthdate', type: 'date' }],
  timeZone: 'Europe/Amsterdam',
};
const usual: CampaignStep[] = [
  { id: 'one', type: 'email', settings: { email: 'hello' } },
  { id: 'two', type: 'wait', settings: day },
  { id: 'three', type: 'email', settings: { email: 'later' } },
];
const summer = '01a2bda1-9f3d-7beb-86fc-c26b89f558a0';
const about = {
  subjects: [
    {
      ...{ on: 'contact:city', kind: 'text', title: 'City', titles: {}, options: [] },
      sensitive: false,
    },
    {
      ...{ on: 'contact:birthdate', kind: 'date', title: 'Birthdate', titles: {}, options: [] },
      sensitive: false,
    },
    {
      ...{ on: 'campaign', kind: 'campaign', title: '', titles: {}, sensitive: false },
      options: [{ value: summer, label: 'Summer school' }],
    },
  ],
  ...{ tags: [], owners: [], segments: [] },
};
const email = (id: string): CampaignStep => ({ id, type: 'email', settings: { email: 'hello' } });
/** A wait, and then a split with two steps on the first path and one on the other. */
const paths: CampaignStep[] = [
  { id: 'wait', type: 'wait', settings: day },
  {
    ...{ id: 'split', type: 'split', name: 'Soon?' },
    settings: {
      paths: [
        {
          id: 'first',
          rules: { match: 'all', rules: [{ on: 'entry:start', is: 'next', value: 30 }] },
        },
      ],
    },
    paths: [
      { id: 'first', steps: [email('a'), email('b')] },
      { id: 'else', steps: [email('c')] },
    ],
  },
];
const contactFields = {
  ...{ groups: [], deleted: [], daysToRestore: 30 },
  fields: [
    ['level', 'Level', 'text'],
    ['visits', 'Visits', 'number'],
  ].map(([name, title, type]) => ({
    ...{ id: name, name, title, type, description: '', groupId: '', required: false, options: [] },
    ...{
      isUnique: false,
      searchable: false,
      sensitive: false,
      pluginType: null,
      pluginTitle: null,
    },
  })),
};
const sources = [
  {
    ...{ id: 'contact', title: 'Contact', titles: {} },
    fields: [{ id: 'contact:first_name', title: 'First name', titles: {}, sample: '' }],
  },
];
let round = 0;

interface Options {
  /** The steps of the versions that were live. */
  live?: CampaignStep[];
  start?: CampaignStart;
  steps?: CampaignStep[];
  spam?: CampaignStep[];
  may?: (key: string) => boolean;
  search?: string;
  direction?: 'rtl';
  size?: [number, number];
  problems?: object[];
  /** For a campaign that was live. */
  state?: object;
  sameAsLive?: true;
  /** What the server says about each step of a test. */
  answers?: (body: { at?: string; path?: string }) => object;
}

const found = {
  contacts: [{ id: 'ada', firstName: 'Ada', lastName: 'Jansen', email: 'ada@example.com' }],
  ...{ total: 1, fields: [] },
};
const nobody = { runs: 0, people: 0, runsNow: 0, peopleNow: 0, failed: 0, spam: 0, spamNow: 0 };
const draftOnly = {
  ...{ status: 'draft', version: null, liveAt: null, stoppedAt: null, changed: true },
  ...{ next: 1, plan: null, endsAt: null, pause: null },
  counts: nobody,
};
const counts = {
  runs: 1200,
  people: 1100,
  runsNow: 40,
  peopleNow: 39,
  failed: 0,
  spam: 0,
  spamNow: 0,
};
const isLive = { ...draftOnly, status: 'live', version: 2, next: 3, counts };
const versions = [
  { number: 2, liveAt: '2026-12-03T10:00:00Z', liveBy: 'Noor', isLive: true, ...counts },
  { number: 1, liveAt: '2026-12-01T10:00:00Z', liveBy: null, isLive: false, ...nobody },
];

const failedSteps = [
  {
    ...{ version: 2, runs: 2, step: { id: 'one', type: 'email', settings: { email: 'hello' } } },
    people: [
      {
        ...{ run: 'run-1', problem: 'key', failedAt: '2026-12-04T10:00:00Z' },
        contact: { id: 'ada', name: 'Ada Jansen' },
      },
      { run: 'run-2', problem: null, failedAt: null, contact: null },
    ],
  },
];

/** The examples that someone pasted. */
const pasted: unknown[] = [];
/** What was asked about the results. */
const looked: string[] = [];
const results = {
  ...{ runs: 1200, people: 1100, runsNow: 40, spam: 0, spamNow: 0, atEnd: 0 },
  steps: {
    one: { done: 1200, waiting: 3, full: 3, failed: 0, paths: {} },
    two: { done: 1160, waiting: 40, full: 0, failed: 0, paths: {} },
  },
  emails: {
    one: {
      ...{ sent: 1190, notSent: 10, followsClicks: 1190, followsOpens: 1000 },
      ...{ clicked: 300, opened: 580, unsubscribed: 4 },
    },
  },
  left: [{ reason: 'end', step: 'two', runs: 1160 }],
};
const waits = {
  ...{ run: 'run-1', contact: { id: 'ada', name: 'Ada Jansen' }, entry: null, version: 2 },
  ...{ startedAt: '2026-12-03T10:00:00Z', endedAt: null, reason: null, step: 'two' },
  ...{
    since: '2026-12-03T10:01:00Z',
    dueAt: '2099-12-05T10:00:00Z',
    fullUntil: null,
    failed: false,
  },
};
const ways = {
  ...{ id: 'run-1', campaign: 'c', version: 2, startedAt: '2026-12-03T10:00:00Z' },
  ...{ endedAt: null, reason: null, failed: false, isAtEnd: false, step: 'two' },
  dueAt: '2099-12-05T10:00:00Z',
  fullUntil: '2099-12-06T10:00:00Z',
  steps: [
    {
      ...{ at: '2026-12-03T10:00:00Z', status: 'sent' },
      step: { id: 'one', type: 'email', name: 'The brochure', settings: {} },
    },
  ],
};

async function open({
  start = { type: 'form', form: 'brochure' },
  steps = usual,
  may = () => true,
  search = '',
  ...options
}: Options = {}) {
  await page.viewport(...(options.size ?? [1512, 900]));
  // A draft lives on after the page, so every test has a campaign of its own.
  const id = `campaign-${round++}`;
  const draft = { format: 1, start, steps, ...(options.spam && { spam: options.spam }) };
  vi.spyOn(window, 'fetch').mockImplementation(async (path, request) => {
    if (String(path).includes('/categories/')) {
      return Response.json(noCategories);
    }
    if (String(path).endsWith('/choices')) {
      return Response.json(choices);
    }
    if (String(path).endsWith('/contact-fields')) {
      return Response.json(contactFields);
    }
    if (String(path).includes('/merge-sources')) {
      return Response.json(sources);
    }
    if (String(path).includes('/campaigns/followed/')) {
      const links = ['https://school.example', 'https://school.example/pottery'];
      return Response.json({ links, former: {}, clicks: true, opens: 'person' });
    }
    if (String(path).endsWith('/event')) {
      if (request?.body) {
        pasted.push(JSON.parse(String(request.body)));
      }
      return Response.json({
        names: [
          { name: 'order.total', type: 'number' },
          { name: 'products.1.name', type: 'text' },
          { name: 'products.count', type: 'number' },
        ],
        ...{ examples: { 'order.total': '49.95' }, at: '2026-12-04T10:00:00Z' },
      });
    }
    if (String(path).endsWith('/campaigns/about')) {
      return Response.json(about);
    }
    if (String(path).endsWith('/contacts/search')) {
      return Response.json(found);
    }
    if (String(path).endsWith('/test')) {
      const body = JSON.parse(String(request?.body));
      asked.push(body);
      return Response.json(sure(options.answers)(body));
    }
    if (String(path).endsWith('/campaigns/secrets')) {
      asked.push(JSON.parse(String(request?.body)));
      return Response.json({ id: secret });
    }
    if (String(path).endsWith('/present')) {
      return Response.json({ people: 3 });
    }
    if (String(path).endsWith('/copy')) {
      copies.push(JSON.parse(String(request?.body)));
      return Response.json({ id: 'copy' });
    }
    const [, action] = String(path).match(/\/(live|stop|pause|continue|failed|plan)$/) ?? [];
    if (action === 'failed' && !request?.body) {
      return Response.json(failedSteps);
    }
    if (action) {
      asked.push({ action, ...JSON.parse(String(request?.body ?? '{}')) });
      return Response.json({ version: 3, runs: 2 });
    }
    if (String(path).endsWith('/versions')) {
      return Response.json(options.state ? versions : []);
    }
    if (String(path).includes('/results?')) {
      looked.push(String(path));
      return Response.json(options.state ? results : { ...results, runs: 0, people: 0 });
    }
    if (String(path).includes('/people/ada')) {
      return Response.json([ways]);
    }
    if (String(path).includes('/people?')) {
      looked.push(String(path));
      return Response.json({ people: [waits], more: false });
    }
    if (String(path).includes('/versions/')) {
      return Response.json({ content: { ...draft, steps: options.live ?? usual.slice(0, 2) } });
    }
    if (request?.method === 'PUT') {
      saved = JSON.parse(String(request.body)).content;
      return Response.json({ problems: options.problems ?? [] });
    }
    if (String(path).endsWith('/campaigns')) {
      const row = {
        ...{ changedAt: '2026-12-01T10:00:00Z', changedBy: 'Noor', steps: 2, shape: {} },
        ...{ status: 'draft', peopleNow: 0 },
      };
      return Response.json([
        { ...row, id: 'a', name: 'Welcome' },
        { ...row, id: 'b', name: 'Open day', changedAt: '2026-12-02T10:00:00Z' },
      ]);
    }
    const revision = 'a'.repeat(32);
    const { problems = [], state = draftOnly } = options;
    const liveRevision = options.sameAsLive ? revision : null;
    return Response.json({ id, name: 'Welcome', draft, revision, problems, state, liveRevision });
  });
  const router = createMemoryRouter(
    [
      { path: '/campaigns', element: <CampaignsPage /> },
      { path: '/campaigns/:id', element: <CampaignPage /> },
    ],
    { initialEntries: [search === 'all' ? '/campaigns' : `/campaigns/${id}${search}`] },
  );
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <LanguageProvider language="en" direction={options.direction}>
      <UserContext value={{ may } as unknown as CurrentUser}>
        <RouterProvider router={router} />
        <Toasts />
      </UserContext>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
    vi.restoreAllMocks();
  };
  if (search !== 'all') {
    await vi.waitFor(() => expect(at('start')).toBeTruthy());
  }
  return router;
}

const at = (id: string) => sure(document.querySelector<HTMLElement>(`[data-step="${id}"]`));
/** The steps from the first to the last. Only the first letters of one with a new id. */
const order = () =>
  [...document.querySelectorAll<HTMLElement>('[data-step]')]
    .slice(1)
    .map(({ dataset }) => (sure(dataset.step).length > 10 ? 'new' : dataset.step));
const focused = () => (document.activeElement as HTMLElement).dataset.step;

test('the canvas shows each step, with when it happens', async () => {
  const only = { days: [1, 2, 3, 4, 5], from: '09:00', to: '17:00' };
  const field = { for: 'field', field: 'entry:start', days: 3, side: 'before', time: '09:00' };
  await open({
    steps: [
      { ...sure(usual[0]), when: { type: 'after', amount: 2, unit: 'days', only } },
      { id: 'two', type: 'wait', settings: field },
      { id: 'three', type: 'email', name: 'The last one', settings: {} },
    ],
  });
  expect(at('start').textContent).toContain('Request a brochure');
  expect(at('one').textContent).toContain('Your brochure');
  expect(at('one').textContent).toContain('After 2 days, Mon to Fri, 09:00 to 17:00');
  expect(at('two').textContent).toContain('3 days before First lesson, 09:00');
  expect(at('three').textContent).toContain('The last one');
});

test('the arrow keys go along the steps, and Alt moves one', async () => {
  await open();
  at('start').focus();
  await userEvent.keyboard('{ArrowRight}{ArrowRight}');
  expect(focused()).toBe('two');
  await userEvent.keyboard('{Alt>}{ArrowLeft}{/Alt}');
  expect(order()).toEqual(['two', 'one', 'three']);
  expect(focused()).toBe('two');
  // It is already the first one.
  await userEvent.keyboard('{Alt>}{ArrowLeft}{/Alt}');
  expect(order()).toEqual(['two', 'one', 'three']);
  await userEvent.keyboard('{Control>}z{/Control}');
  expect(order()).toEqual(['one', 'two', 'three']);
  await userEvent.keyboard('{End}{Delete}');
  expect(order()).toEqual(['one', 'two']);
  expect(focused()).toBe('two');
  await vi.waitFor(() => expect(saved?.steps.map(({ id }) => id)).toEqual(['one', 'two']));
});

test('from right to left, the left arrow goes on', async () => {
  await open({ direction: 'rtl' });
  at('start').focus();
  await userEvent.keyboard('{ArrowLeft}');
  expect(focused()).toBe('one');
  expect(at('one').getBoundingClientRect().right).toBeLessThan(
    at('start').getBoundingClientRect().left,
  );
});

test('a plus adds a step at its place, and the keyboard goes to the settings', async () => {
  await open();
  at('one').focus();
  await userEvent.keyboard('{Tab}');
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Add a step at place 2');
  await userEvent.keyboard('{Enter}');
  await page.getByRole('menuitem', { name: 'Wait' }).click();
  expect(order()).toEqual(['one', 'new', 'two', 'three']);
  expect(document.activeElement).toBe(page.getByLabelText('Name of this step').element());
  await userEvent.keyboard('{Escape}');
  expect(focused()).toHaveLength(32);
});

/** Drags with a mouse, from the middle of an element to a place in the window. */
function drag(from: Element, x: number, y: number) {
  const { left, top, width, height } = from.getBoundingClientRect();
  const send = (type: string, target: EventTarget, clientX: number, clientY: number) =>
    target.dispatchEvent(
      new PointerEvent(type, {
        ...{ clientX, clientY, bubbles: true, cancelable: true, pointerId: 1 },
        ...{ pointerType: 'mouse', button: 0 },
      }),
    );
  send('pointerdown', from, left + width / 2, top + height / 2);
  send('pointermove', window, x + 20, y);
  send('pointermove', window, x, y);
  send('pointerup', window, x, y);
}

test('someone drags a new step and a step that is there', async () => {
  await open();
  const { left, top } = at('two').getBoundingClientRect();
  drag(page.getByRole('button', { name: 'Email', exact: true }).element(), left - 10, top + 20);
  await vi.waitFor(() => expect(order()).toEqual(['one', 'new', 'two', 'three']));
  const first = at('one').getBoundingClientRect();
  drag(at('three'), first.left - 10, first.top + 20);
  await vi.waitFor(() => expect(order()).toEqual(['three', 'one', 'new', 'two']));
  // Next to the canvas is no place.
  drag(at('three'), 700, 30);
  await new Promise((done) => setTimeout(done, 50));
  expect(order()).toEqual(['three', 'one', 'new', 'two']);
});

test('a copied step can be pasted in another campaign', async () => {
  await open();
  at('two').focus();
  await userEvent.keyboard('{Control>}c{/Control}');
  stop();
  await open({ steps: [] });
  at('start').focus();
  await userEvent.keyboard('{Control>}v{/Control}');
  expect(order()).toEqual(['new']);
  await vi.waitFor(() => expect(saved?.steps).toMatchObject([{ type: 'wait', settings: day }]));
  expect(sure(sure(saved).steps[0]).id).not.toBe('two');
});

test('the settings of a wait change with what it waits for', async () => {
  await open();
  at('two').click();
  await page.getByLabelText('How long').fill('3');
  await vi.waitFor(() => expect(at('two').textContent).toContain('3 days'));
  await page.getByRole('switch', { name: 'At a time of the day' }).click();
  await page.getByRole('switch', { name: 'Only on certain days and hours' }).click();
  await page.getByRole('checkbox', { name: 'Friday' }).click();
  await vi.waitFor(() =>
    expect(saved?.steps[1]?.settings).toEqual({
      ...{ for: 'period', amount: 3, unit: 'days', time: '09:00' },
      only: { days: [1, 2, 3, 4], from: '09:00', to: '17:00' },
    }),
  );
  await page.getByRole('combobox', { name: 'Wait' }).click();
  await page.getByRole('option', { name: 'Until a date of the form or contact' }).click();
  await page.getByRole('combobox', { name: 'Which date' }).click();
  await page.getByRole('option', { name: 'Birthdate' }).click();
  await vi.waitFor(() =>
    expect(saved?.steps[1]?.settings).toEqual({
      ...{ for: 'field', field: 'contact:birthdate', days: 1, side: 'before', time: '09:00' },
    }),
  );
});

test('Check says what is missing, and brings someone there', async () => {
  const problems = [
    { at: 'three', problem: 'own', detail: 'Publish it.', details: { nl: 'Publiceer die.' } },
  ];
  await open({ problems });
  // Nobody has to see that before they ask.
  expect(at('three').textContent).not.toContain('Publish it.');
  await page.getByRole('button', { name: 'Check' }).click();
  const line = page.getByRole('link', { name: /Step 3, .*Meet your teacher.*: Publish it\./ });
  await line.or(page.getByRole('button', { name: /Step 3/ })).click();
  expect(at('three').textContent).toContain('Publish it.');
  expect(document.activeElement).toBe(page.getByLabelText('Name of this step').element());
});

test('on a phone it is a list, with the same steps', async () => {
  await open({ size: [390, 844] });
  const [first, second] = [at('one'), at('two')].map((step) => step.getBoundingClientRect());
  expect(sure(second).top).toBeGreaterThan(sure(first).bottom);
  await page.getByRole('button', { name: 'Canvas' }).click();
  await vi.waitFor(() =>
    expect(at('two').getBoundingClientRect().left).toBeGreaterThan(
      at('one').getBoundingClientRect().right,
    ),
  );
});

test('someone who may only look cannot change anything', async () => {
  await open({ may: (key) => key === 'campaigns.view' });
  expect(page.getByRole('button', { name: /^Add a step/ }).elements()).toHaveLength(0);
  at('two').focus();
  await userEvent.keyboard('{Delete}');
  expect(order()).toEqual(['one', 'two', 'three']);
  at('two').click();
  await expect.element(page.getByLabelText('How long')).toBeDisabled();
  expect(page.getByRole('button', { name: 'Remove step' }).elements()).toHaveLength(0);
});

test('the paths of a split are below each other, and the arrow keys go to them', async () => {
  await open({ steps: paths });
  await expect.element(page.getByText('Yes', { exact: true })).toBeVisible();
  const [a, c] = ['a', 'c'].map((id) => at(id).getBoundingClientRect());
  expect(sure(c).top).toBeGreaterThan(sure(a).bottom);
  expect(sure(a).left).toBeGreaterThan(at('split').getBoundingClientRect().right);
  at('split').focus();
  const go = async (key: string) => {
    await userEvent.keyboard(key);
    return focused();
  };
  expect(await go('{ArrowRight}')).toBe('a');
  expect(await go('{ArrowDown}')).toBe('c');
  expect(await go('{ArrowUp}')).toBe('a');
  expect(await go('{ArrowRight}')).toBe('b');
  await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}');
  expect(order()).toEqual(['wait', 'split', 'a', 'c', 'b']);
  expect(focused()).toBe('b');
  await expect.element(page.getByText(/is now on the path .*No/)).toBeInTheDocument();
  // The first step of a path goes back to the split, and then in front of it.
  expect(await go('{ArrowLeft}{ArrowLeft}')).toBe('split');
  at('a').focus();
  await userEvent.keyboard('{Alt>}{ArrowLeft}{/Alt}');
  expect(order()).toEqual(['wait', 'a', 'split', 'c', 'b']);
});

test('from right to left, the lines go to the paths on the left', async () => {
  await open({ steps: paths, direction: 'rtl' });
  const split = at('split').getBoundingClientRect();
  await vi.waitFor(() => {
    const lines = [...document.querySelectorAll('[data-canvas] path[d^=M]')].filter(
      (line) => sure(sure(line.closest('svg')).parentElement).dataset.canvas !== undefined,
    );
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      expect(Math.abs(line.getBoundingClientRect().right - split.left)).toBeLessThan(4);
    }
  });
});

test('a new split takes what comes after it along on its first path', async () => {
  await open();
  at('one').focus();
  await userEvent.keyboard('{Tab}{Enter}');
  await page.getByRole('menuitem', { name: 'Split at random' }).click();
  await expect.element(page.getByText('Path 1, 50%')).toBeVisible();
  await vi.waitFor(() => expect(saved?.steps).toHaveLength(2));
  expect(
    sure(sure(sure(saved).steps[1]).paths).map(({ steps }) => steps.map(({ id }) => id)),
  ).toEqual([['two', 'three'], []]);
  // Three paths are as even as they can be.
  await page.getByRole('button', { name: 'Add a path' }).click();
  await expect.element(page.getByText('Path 1, 34%')).toBeVisible();
  await page.getByRole('spinbutton', { name: 'Percentage' }).first().fill('50');
  await expect.element(page.getByText('Together: 116%')).toBeVisible();
  await page.getByRole('button', { name: 'Divide evenly' }).click();
  await expect.element(page.getByText('Together: 100%')).toBeVisible();
});

test('someone chooses with rules who takes a path', async () => {
  await open({ steps: paths });
  await page.elementLocator(at('split')).click();
  await expect.element(page.getByText(/First lesson.* is in the next 30 days/)).toBeVisible();
  await page.getByRole('button', { name: 'Change who' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Add a rule' }).click();
  await dialog.getByRole('button', { name: 'Save' }).click();
  // It is not finished, so nothing changes yet.
  await expect.element(dialog.getByText('Some rules are not finished.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Add a path' }).click();
  await expect.element(page.getByText('Path 2', { exact: true })).toBeVisible();
  await expect.element(page.getByText('Everyone else', { exact: true })).toBeVisible();
});

test('a path that goes away takes its steps along, and Undo brings them back', async () => {
  await open({ steps: paths });
  await page.elementLocator(at('split')).click();
  await page.getByRole('button', { name: 'Add a path' }).click();
  await page.getByRole('button', { name: /Remove the path .*Path 1/ }).click();
  expect(order()).toEqual(['wait', 'split', 'c']);
  await expect.element(page.getByText(/Path 1.* is removed, with 2 steps/)).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).last().click();
  expect(order()).toEqual(['wait', 'split', 'a', 'b', 'c']);
});

test('a path goes on at a step of another path, and then that step stands after it', async () => {
  await open({ steps: paths });
  await page.getByRole('button', { name: /Add a step on the path .*No/ }).click();
  await page.getByRole('menuitem', { name: 'Go on at another step' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Step/ }).click();
  await page.getByRole('option').nth(1).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await vi.waitFor(() => expect(sure(sure(sure(saved?.steps[1]).paths)[1]).to).toBe('b'));
  const button = page.getByRole('button', { name: /Goes on at/ });
  await vi.waitFor(() =>
    expect(at('b').getBoundingClientRect().left).toBeGreaterThan(
      button.element().getBoundingClientRect().right,
    ),
  );
  await button.click();
  await page.getByRole('button', { name: 'End the path here' }).click();
  await vi.waitFor(() => expect(sure(sure(sure(saved?.steps[1]).paths)[1]).to).toBeUndefined());
});

test('someone drags a step to another path, also in an empty one', async () => {
  const steps = structuredClone(paths);
  sure(sure(sure(steps[1]).paths)[1]).steps = [];
  await open({ steps });
  const plus = page.getByRole('button', { name: /Add a step on the path .*No/ }).element();
  const { left, top } = plus.getBoundingClientRect();
  drag(at('wait'), left + 10, top + 10);
  await vi.waitFor(() => expect(order()).toEqual(['split', 'a', 'b', 'wait']));
});

test('nothing comes after a split, and the list shows its paths too', async () => {
  await open({ steps: paths, search: '?view=list' });
  await expect.element(page.getByRole('list', { name: /Paths after .*Soon/ })).toBeVisible();
  at('split').focus();
  await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
  expect(focused()).toBe('c');
  // Up from the first place of a path is the end of the path before it.
  await userEvent.keyboard('{Alt>}{ArrowUp}{/Alt}');
  expect(order()).toEqual(['wait', 'split', 'a', 'b', 'c']);
  await vi.waitFor(() => expect(sure(sure(sure(saved?.steps[1]).paths)[0]).steps).toHaveLength(3));
  at('wait').focus();
  await userEvent.keyboard('{Control>}c{/Control}');
  at('split').focus();
  await userEvent.keyboard('{Control>}v{/Control}');
  await expect.element(page.getByText('This does not fit here')).toBeVisible();
  await userEvent.keyboard('{Delete}');
  await vi.waitFor(() => expect(order()).toEqual(['wait', 'a', 'b', 'c']));
});

test('a step of a plugin that is gone stays, and someone can remove it', async () => {
  const gone = { type: 'shop:order', kind: 'Order', pluginName: 'Shop', settings: {} };
  await open({ steps: [{ id: 'one', ...gone }] });
  expect(at('one').textContent).toContain('Order');
  at('one').click();
  await expect.element(page.getByText(/This step comes from .*Shop/)).toBeVisible();
  await page.getByRole('button', { name: 'Remove step' }).click();
  expect(order()).toEqual([]);
});

test('the list keeps its search and order in the address', async () => {
  const router = await open({ search: 'all' });
  const names = () =>
    page
      .getByRole('heading', { level: 2 })
      .elements()
      .map(({ textContent }) => textContent);
  await vi.waitFor(() => expect(names()).toEqual(['Open day', 'Welcome']));
  await page.getByRole('combobox', { name: 'Sort' }).click();
  await page.getByRole('option', { name: 'Name, Z to A' }).click();
  await vi.waitFor(() => expect(names()).toEqual(['Welcome', 'Open day']));
  expect(router.state.location.search).toBe('?sort=name-desc');
  await page.getByLabelText('Search campaigns').fill('open');
  await vi.waitFor(() => expect(names()).toEqual(['Open day']));
  await vi.waitFor(() => expect(router.state.location.hash).toBe('#search=open'));
});

test('a copy asks again what starts it', async () => {
  await open();
  await page.getByRole('button', { name: 'More for Welcome' }).click();
  await page.getByRole('menuitem', { name: 'Duplicate' }).click();
  await expect.element(page.getByLabelText('Name', { exact: true })).toHaveValue('Copy of Welcome');
  await expect.element(page.getByText('Request a brochure').last()).toBeVisible();
  await page.getByRole('button', { name: 'Duplicate' }).last().click();
  await vi.waitFor(() =>
    expect(copies).toEqual([
      { name: 'Copy of Welcome', start: { type: 'form', form: 'brochure' } },
    ]),
  );
});

test('a live campaign shows the version that is live, and nobody can change it', async () => {
  await open({ state: isLive });
  expect(order()).toEqual(['one', 'two']);
  expect(document.querySelector('[data-page]')?.getAttribute('data-page')).toBe('wine');
  await expect.element(page.getByText('runs, by 1,100 people')).toBeVisible();
  expect(page.getByRole('button', { name: 'Add a step at the end' }).elements()).toEqual([]);
  at('two').focus();
  await userEvent.keyboard('{Delete}');
  expect(order()).toEqual(['one', 'two']);
  await userEvent.keyboard('{Enter}');
  expect(document.activeElement?.closest('[data-fields]')).not.toBeNull();
  await userEvent.keyboard('{Escape}');
  expect(document.activeElement).toBe(at('two'));
  await page.getByRole('button', { name: 'Draft' }).click();
  await vi.waitFor(() => expect(order()).toEqual(['one', 'two', 'three']));
  expect(document.querySelector('[data-page]')?.getAttribute('data-page')).toBe('white');
});

test('going live asks what happens to whoever is in it', async () => {
  await open({ state: isLive, search: '?version=draft' });
  await page.getByRole('button', { name: 'Put live' }).click();
  const dialog = page.getByRole('dialog', { name: 'Put version 3 live?' });
  await dialog.getByText('End them now').click();
  await dialog.getByRole('button', { name: 'Put live' }).click();
  await vi.waitFor(() =>
    expect(asked).toEqual([{ action: 'live', revision: 'a'.repeat(32), endOlder: true }]),
  );
  await expect.element(page.getByText('Version 3 is live')).toBeVisible();
});

test('a campaign that is not finished does not go live', async () => {
  await open({ problems: [{ at: 'three', problem: 'no-amount' }] });
  await page.getByRole('button', { name: 'Put live' }).click();
  await expect.element(page.getByText(/Step 3, .*Fill in how long/)).toBeVisible();
  expect(page.getByRole('dialog').elements()).toEqual([]);
});

test('someone stops a campaign and lets people finish', async () => {
  await open({ state: isLive });
  await page.getByRole('button', { name: 'Stop' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Stop' }).click();
  await vi.waitFor(() => expect(asked).toEqual([{ action: 'stop', endRuns: false }]));
});

test('the versions say who put them live, and open on the canvas', async () => {
  const router = await open({ state: isLive });
  await page.getByRole('button', { name: 'More for Welcome' }).click();
  await page.getByRole('menuitem', { name: 'Versions' }).click();
  await expect
    .element(page.getByRole('button', { name: '1,200 runs by 1,100 people' }))
    .toBeVisible();
  await page.getByRole('button', { name: 'Open Version 1' }).click();
  expect(router.state.location.search).toContain('version=1');
  await expect
    .element(page.getByRole('button', { name: 'Version 1', exact: true }))
    .toHaveAttribute('aria-pressed', 'true');
});

test('the start says who can start again, and what happens at the end', async () => {
  await open();
  at('start').click();
  await page.getByRole('switch', { name: 'Contacts can be in it several times at once' }).click();
  await vi.waitFor(() => expect(saved?.start).toMatchObject({ form: 'brochure', single: true }));
  await page.getByRole('switch', { name: 'Contacts can start this campaign again' }).click();
  await page.getByRole('switch', { name: 'Leave at the end of a path' }).click();
  await vi.waitFor(() => expect(saved).toMatchObject({ start: { once: true }, stay: true }));
  expect(saved?.start.single).toBeUndefined();
});

test('someone chooses who leaves early, changes it, and takes it away again', async () => {
  await open();
  at('start').click();
  const group = page.getByRole('group', { name: 'Who leaves early' });
  const said = () => sure(group.element().textContent).replace(/[\u2068\u2069“”]/g, '');
  await vi.waitFor(() => expect(said()).toContain('Nobody'));
  await group.getByRole('button', { name: 'Choose who' }).click();
  const dialog = page.getByRole('dialog', { name: 'Who leaves early' });
  // An answer is not in it, because these rules are about the contact.
  await dialog.getByText('Choose what it is about').click();
  await expect.element(page.getByRole('option', { name: 'First lesson' })).not.toBeInTheDocument();
  await page.getByRole('option', { name: 'City' }).click();
  await dialog.getByRole('textbox').last().fill('Utrecht');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await vi.waitFor(() =>
    expect(saved?.exits).toEqual({
      match: 'all',
      rules: [{ on: 'contact:city', is: 'is', value: 'Utrecht' }],
    }),
  );
  await vi.waitFor(() => expect(said()).toContain('City is Utrecht'));
  await group.getByRole('button', { name: 'Change who' }).click();
  await dialog.getByRole('button', { name: 'Nobody leaves early' }).click();
  await vi.waitFor(() => expect(saved?.exits).toBeUndefined());
  await vi.waitFor(() => expect(said()).toContain('Nobody'));
  // Undo brings the rules back.
  await page.getByRole('button', { name: 'Undo' }).click();
  await vi.waitFor(() => expect(saved?.exits?.rules).toHaveLength(1));
});

test('a copy can start with a segment or a plugin, and then goes once', async () => {
  await open();
  await page.getByRole('button', { name: 'More for Welcome' }).click();
  await page.getByRole('menuitem', { name: 'Duplicate' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('Someone orders').click();
  await dialog.getByText('Someone joins a segment').click();
  await dialog.getByLabelText('Segment', { exact: true }).first().click();
  await page.getByRole('option', { name: /Newsletter/ }).click();
  await dialog.getByRole('button', { name: 'Duplicate' }).click();
  await vi.waitFor(() =>
    expect(copies).toEqual([
      { name: 'Copy of Welcome', start: { type: 'segment', segment: 'newsletter', once: true } },
    ]),
  );
});

test('a segment has its own choices, and says how many people start right away', async () => {
  await open({ start: { type: 'segment', segment: 'newsletter', once: true } });
  expect(at('start').textContent).toContain('Newsletter');
  at('start').click();
  await page.getByRole('switch', { name: /Whoever is in the segment already/ }).click();
  await page.getByRole('switch', { name: /End the run when someone leaves/ }).click();
  await vi.waitFor(() =>
    expect(saved?.start).toMatchObject({ skipPresent: true, endOnLeave: true, once: true }),
  );
  await expect.element(page.getByText(/\{segment:joined\}/)).toBeVisible();
  await page.getByRole('button', { name: 'Put live' }).click();
  await expect
    .element(page.getByText('3 contacts who are in the segment now start right away.'))
    .toBeVisible();
});

test('a start of a plugin shows what comes with it, also when the plugin is gone', async () => {
  await open({ start: { type: 'plugin', start: 'shop:ordered', pluginName: 'Shop' } });
  expect(at('start').textContent).toContain('Someone orders');
  at('start').click();
  await expect.element(page.getByText(/\{start:delivery\}/)).toBeVisible();
  stop();
  await open({ start: { type: 'plugin', start: 'old:bought', pluginName: 'Old shop' } });
  expect(at('start').textContent).toContain('Old shop');
});

test('a start by another system shows its address, and what it sent', async () => {
  await open({ start: { type: 'event' } });
  at('start').click();
  await expect
    .element(page.getByText(/^http.*\/api\/v1\/campaigns\/campaign-\d+\/runs$/))
    .toBeVisible();
  await page.getByText('Example request').click();
  // Invented values, in the shape of what came in before.
  const example = page.getByText(/^curl /).element().textContent;
  expect(example).toContain('"products": [');
  expect(example).not.toContain('49.95');
  await expect.element(page.getByText(/\{event:order\.total\}/)).toBeVisible();
  await expect.element(page.getByText(/49\.95/)).toBeVisible();

  await page.getByRole('combobox', { name: /Type of .*order\.total/ }).click();
  await page.getByRole('option', { name: 'Text', exact: true }).click();
  await vi.waitFor(() =>
    expect(saved?.start).toEqual({
      ...{ type: 'event', types: [{ name: 'order.total', type: 'text' }] },
    }),
  );
  await page.getByRole('button', { name: 'Add a name' }).click();
  await page.getByLabelText('Name', { exact: true }).fill('order date');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect.element(page.getByText(/Use letters without accents/)).toBeVisible();
  await page.getByLabelText('Name', { exact: true }).fill('order.date');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect.element(page.getByText(/\{event:order\.date\}/)).toBeVisible();
  await page.getByRole('button', { name: /Remove .*order\.date/ }).click();
  expect(page.getByText(/\{event:order\.date\}/).elements()).toEqual([]);
});

test('someone pastes a whole request, and only its data counts', async () => {
  await open({ start: { type: 'event' } });
  at('start').click();
  await page.getByRole('button', { name: 'Paste an example' }).click();
  const json = page.getByLabelText('Data in JSON');
  await json.fill('{ "order": ');
  await page.getByRole('button', { name: 'Read example' }).click();
  await expect.element(page.getByText(/This is not valid JSON/)).toBeVisible();
  await json.fill('{ "contact": { "email": "eva@example.com" }, "data": { "code": "A1" } }');
  await page.getByRole('button', { name: 'Read example' }).click();
  await vi.waitFor(() => expect(pasted).toEqual([{ data: { code: 'A1' } }]));
});

test('nothing goes live again when nothing changed', async () => {
  await open({ state: isLive, sameAsLive: true, search: '?version=draft' });
  await page.getByRole('button', { name: 'Put live' }).click();
  await expect.element(page.getByText('This is already live, nothing has changed')).toBeVisible();
  expect(page.getByRole('dialog').elements()).toEqual([]);
});

test('rules can be about another campaign, and compare an answer with the contact', async () => {
  const rules = [
    { on: 'campaign', is: 'any', value: [summer] },
    { on: 'entry:start', is: 'same', value: 'contact:birthdate' },
  ];
  const [wait, split] = structuredClone(paths) as [CampaignStep, Json];
  split.settings.paths[0].rules.rules = rules;
  await open({ steps: [wait, split] });
  await page.elementLocator(at('split')).click();
  const said = () => sure(document.body.textContent).replace(/[\u2068\u2069]/g, '');
  await vi.waitFor(() =>
    expect(said()).toContain(
      'Now in campaign one of Summer school and First lesson is the same as Birthdate of the contact',
    ),
  );
  await page.getByRole('button', { name: 'Change who' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', { name: 'What it says' }).last().click();
  await page.getByRole('option', { name: 'is not the same as' }).click();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await vi.waitFor(() => {
    const { paths } = sure(sure(saved).steps[1]).settings as { paths: Json[] };
    expect(paths[0].rules.rules).toEqual([rules[0], { ...rules[1], is: 'differs' }]);
  });
});

test('someone pauses a campaign, and chooses what happens when it goes on', async () => {
  await open({ state: isLive });
  await page.getByRole('button', { name: 'Pause' }).click();
  await vi.waitFor(() => expect(asked).toEqual([{ action: 'pause' }]));
  await expect.element(page.getByText('The campaign is paused')).toBeVisible();
});

const pause = { at: '2026-12-05T10:00:00Z', by: 'Noor', reason: null, waited: 12, kept: 1 };

test('a paused campaign says who did it, and asks about waits and kept entries', async () => {
  await open({ state: { ...isLive, status: 'paused', pause } });
  await expect.element(page.getByText(/Paused since .* by .*Noor/)).toBeVisible();
  expect(document.querySelector('[data-page]')?.getAttribute('data-page')).toBe('white');
  await page.getByRole('button', { name: 'Continue' }).click();
  const dialog = page.getByRole('dialog');
  await expect
    .element(dialog.getByText('The waits of 12 runs ended during the pause'))
    .toBeVisible();
  await dialog.getByText('Wait longer').click();
  await dialog.getByText('Leave them out').click();
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await vi.waitFor(() =>
    expect(asked).toEqual([{ action: 'continue', waitLonger: true, startKept: false }]),
  );
});

test('failed runs can be tried again together, or ended one by one', async () => {
  const reason = { version: 2, step: 'one', failed: 1200 };
  await open({ state: { ...isLive, status: 'paused', pause: { ...pause, by: null, reason } } });
  await expect.element(page.getByText(/a step did not work for 1,200 runs/)).toBeVisible();
  await page.getByRole('button', { name: 'See what does not work' }).click();
  await expect.element(page.getByText(/The mail service does not know the key/)).toBeVisible();
  await expect.element(page.getByText('Someone you cannot see')).toBeVisible();
  await page.getByRole('button', { name: 'Try all again' }).click();
  const all = { version: 2, step: 'one' };
  await vi.waitFor(() => expect(asked).toEqual([{ action: 'failed', what: 'again', which: all }]));
  await page.getByRole('button', { name: 'More for Ada Jansen' }).click();
  await page.getByRole('menuitem', { name: 'End run' }).click();
  // That cannot be undone, so it asks first.
  expect(asked).toHaveLength(1);
  await page
    .getByRole('dialog', { name: 'End this run?' })
    .getByRole('button', { name: 'End run' })
    .click();
  await vi.waitFor(() =>
    expect(asked[1]).toEqual({ action: 'failed', what: 'end', which: { run: 'run-1' } }),
  );
});

test('a version can go live later, but not without a date', async () => {
  await open({ state: isLive, search: '?version=draft' });
  await page.getByRole('button', { name: 'Put live' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('At a date and time').click();
  await dialog.getByRole('button', { name: 'Plan' }).click();
  await expect.element(dialog.getByText('Fill in a date and a time.')).toBeVisible();
  expect(asked).toEqual([]);
});

test('someone cancels a plan', async () => {
  const plan = { version: 3, at: '2027-02-01T08:00:00Z' };
  await open({ state: { ...isLive, plan } });
  await expect.element(page.getByText(/Version 3 goes live on/)).toBeVisible();
  await expect
    .element(page.getByRole('link', { name: 'Open Version 3' }))
    .toHaveAttribute('href', expect.stringContaining('version=3'));
  await page.getByRole('button', { name: 'Cancel plan' }).click();
  await vi.waitFor(() => expect(asked).toEqual([{ action: 'plan' }]));
});

const random: CampaignStep = {
  ...{ id: 'random', type: 'random' },
  settings: {
    paths: [
      { id: 'a', percent: 50, name: 'Short' },
      { id: 'b', percent: 50, name: 'Long' },
    ],
  },
  paths: [
    { id: 'a', steps: [] },
    { id: 'b', steps: [] },
  ],
};
async function startTest() {
  await page.getByRole('button', { name: 'Test', exact: true }).click();
  await page.getByLabelText('Contact').first().click();
  await page.getByRole('option', { name: /Ada Jansen/ }).click();
  await page.getByRole('button', { name: 'Start the test' }).click();
}

test('someone tests a campaign with one person, and presses a button instead of waiting', async () => {
  const start = { entry: '2026-12-01T10:00:00Z' };
  await open({
    steps: [sure(usual[0]), sure(usual[1]), random],
    answers({ at, path }) {
      if (!at) {
        return { start, next: { step: 'one', at: '2026-12-02T10:00:00Z' } };
      }
      if (at === 'one') {
        const email = { subject: 'Hello Ada', hides: false };
        const next = { step: 'two', at: '2026-12-03T10:00:00Z' };
        return { start, done: { step: 'one', email }, next };
      }
      if (at === 'two') {
        return {
          start,
          done: { step: 'two' },
          next: { step: 'random', at: '2026-12-03T10:00:00Z' },
        };
      }
      if (!path) {
        return { start, choose: { step: 'random', why: 'chance' } };
      }
      return { start, done: { step: 'random', path }, ended: 'end' };
    },
  });
  await startTest();
  const says = (words: RegExp) =>
    vi.waitFor(() =>
      expect(document.querySelector('dialog [role=status]')?.textContent).toMatch(words),
    );
  await says(/Next: .*Your brochure/);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  // The keyboard stays at the button, so Enter goes on.
  await vi.waitFor(() =>
    expect(document.activeElement?.textContent).toMatch(/without waiting|Do this/),
  );
  await button('Do this step').or(button('Go on without waiting')).click();
  await expect.element(page.getByText('The contact would get this email now.')).toBeVisible();
  await button('Show the email').click();
  await expect.element(page.getByText('Hello Ada')).toBeVisible();
  expect(sure(document.querySelector('iframe')).src).toContain('/test/email?contact=ada');
  await says(/Wait: 1 day.*waits here until 3 December 2026/);
  await button('Go on without waiting').click();
  await says(/Next: .*Split at random/);
  await button('Do this step').click();
  await expect.element(button('Do this step')).toBeDisabled();
  await page.getByRole('radio', { name: /Long/ }).click();
  await button('Do this step').click();
  await says(/The campaign ends here for this contact/);
  await expect.element(page.getByText(/Took the path .*Long/)).toBeVisible();
  expect(asked.at(-1)).toMatchObject({ contact: 'ada', at: 'random', path: 'b', toMe: false });
  await button('Done').click();
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
});

test('a test does not start while something is missing, and needs the contacts', async () => {
  await open({ problems: [{ at: 'one', problem: 'own', text: 'Choose an email.' }] });
  await page.getByRole('button', { name: 'Test', exact: true }).click();
  await expect.element(page.getByRole('alert').first()).toBeVisible();
  expect(document.querySelector('dialog[open]')).toBeNull();
  stop();
  await open({ may: (key) => key !== 'contacts.view' });
  expect(page.getByRole('button', { name: 'Test', exact: true }).elements()).toEqual([]);
});

test('on a phone, the test is in the menu', async () => {
  await open({ size: [390, 844], answers: () => ({ start: {}, ended: 'exit', exitHidden: true }) });
  await page.getByRole('button', { name: 'More for Welcome' }).click();
  await page.getByRole('menuitem', { name: 'Test with one person' }).click();
  await expect.element(page.getByRole('button', { name: 'Start the test' })).toBeDisabled();
});

const act = (id: string, type: string, settings: object): CampaignStep =>
  ({ id, type, settings }) as CampaignStep;

test('the steps that change something say what they do', async () => {
  await open({
    steps: [
      act('fields', 'fields', { changes: [{ field: 'first_name', how: 'empty' }] }),
      act('tags', 'tags', { add: ['Pupil'], remove: [] }),
      act('owner', 'owner', { way: 'turn', users: ['bo', 'mila'] }),
      act('segment', 'segment', { way: 'out', segment: 'newsletter' }),
      act('mail', 'colleague', { to: 'user', user: 'bo', text: [], language: 'en' }),
      act('next', 'start', { other: true, campaign: 'summer' }),
      act('again', 'start', {}),
    ],
  });
  const says = (id: string) => sure(at(id).textContent).replace(/[\u2068\u2069]/g, '');
  expect(says('fields')).toContain('First name');
  expect(says('tags')).toContain('Add tags: Pupil');
  expect(says('owner')).toContain('Bo and Mila in turn');
  expect(says('segment')).toContain('Remove from Newsletter');
  expect(says('mail')).toContain('Bo');
  expect(says('next')).toContain('Summer school');
  expect(says('again')).toContain('This campaign again');
});

test('a number can go up, and a text cannot', async () => {
  await open({ steps: [act('one', 'fields', { changes: [] })] });
  await userEvent.click(at('one'));
  await page.getByRole('button', { name: /^Field/ }).click();
  await page.getByRole('option', { name: 'Level' }).click();
  await page.getByRole('combobox', { name: /What happens/ }).click();
  await expect.element(page.getByRole('option', { name: 'Copy a value' })).toBeVisible();
  expect(page.getByRole('option', { name: 'Add or subtract' }).elements()).toHaveLength(0);
  await userEvent.keyboard('{Escape}');
  await page.getByRole('button', { name: /^Field/ }).click();
  await page.getByRole('option', { name: 'Visits' }).click();
  await page.getByRole('combobox', { name: /What happens/ }).click();
  await page.getByRole('option', { name: 'Add or subtract' }).click();
  await page.getByLabelText(/^Amount/).fill('-2');
  await vi.waitFor(() =>
    expect(sure(saved?.steps[0]).settings).toEqual({
      changes: [{ field: 'visits', how: 'add', amount: -2 }],
    }),
  );
});

test('steps can follow after leaving another campaign, and not after leaving this one', async () => {
  await open({
    steps: [act('one', 'leave', { other: true, campaign: 'summer' }), act('two', 'leave', {})],
  });
  expect(order()).toEqual(['one', 'two']);
  await userEvent.click(at('one'));
  await page.getByRole('combobox', { name: /Which campaign/ }).click();
  await page.getByRole('option', { name: 'This campaign' }).click();
  await vi.waitFor(() => expect(sure(saved?.steps[0]).settings).toEqual({}));
});

test('deleting a contact warns in the step, on the canvas and before it goes live', async () => {
  await open({
    steps: [act('one', 'tags', { add: ['Old'], remove: [] }), act('two', 'delete', {})],
  });
  await expect.element(page.getByText('Can’t be undone')).toBeVisible();
  // Nothing can come after it.
  expect(page.getByRole('button', { name: /at the end/ }).query()).toBeNull();
  await userEvent.click(at('two'));
  await expect.element(page.getByText(/This deletes the contact for good/)).toBeVisible();
  await page.getByRole('button', { name: 'Put live' }).click();
  const dialog = page.getByRole('dialog');
  await expect.element(dialog.getByText(/deletes contacts for good/)).toBeVisible();
});

const secret = '0199f1e2-7d35-7c18-a0f4-3b9d5e6c2a81';
test('a system gets data, and a secret value only stays as a number', async () => {
  const start = { method: 'POST', address: [], headers: [], format: 'json', content: [] };
  await open({ steps: [act('one', 'system', start)] });
  await userEvent.click(at('one'));
  await page.getByRole('textbox', { name: 'Address' }).click();
  await userEvent.keyboard('https://shop.example/orders');
  await page.getByRole('textbox', { name: 'Content', exact: true }).click();
  await userEvent.keyboard('{{"email": "{{{{contact:first_name}}"}');
  await page.getByRole('button', { name: 'Add a header' }).click();
  await page.getByRole('textbox', { name: 'Header', exact: true }).fill('Authorization');
  await page.getByRole('switch', { name: 'Keep it secret' }).click();
  const address = [{ type: 'text', text: 'https://shop.example/orders' }];
  asked.length = 0;
  await page.getByLabelText('Value', { exact: true }).fill('Bearer abc');
  await page.getByRole('button', { name: 'Save the value' }).click();
  await expect.element(page.getByText('The value is saved.')).toBeVisible();
  expect(asked).toEqual([{ value: 'Bearer abc', address }]);
  await vi.waitFor(() =>
    expect(sure(saved?.steps[0]).settings).toEqual({
      ...{ method: 'POST', format: 'json', address },
      headers: [{ name: 'Authorization', value: [], secret }],
      content: [
        { type: 'text', text: '{"email": "' },
        { type: 'field', field: 'contact:first_name', fallback: '' },
        { type: 'text', text: '"}' },
      ],
    }),
  );
  expect(at('one').textContent).toContain('shop.\u200bexample');
});

test('nobody can add a step that does what they may not do', async () => {
  await open({ may: (key) => key !== 'contacts.edit' });
  const shelf = page.getByRole('region', { name: 'Add a step' });
  await expect.element(shelf.getByRole('button', { name: /Start campaign/ })).toBeVisible();
  expect(shelf.getByRole('button', { name: /Change tags/ }).elements()).toHaveLength(0);
});

test('a text field takes merge tags', async () => {
  await open({ steps: [act('one', 'fields', { changes: [] })] });
  await userEvent.click(at('one'));
  await page.getByRole('button', { name: /^Field/ }).click();
  await page.getByRole('option', { name: 'Level' }).click();
  await page.getByRole('textbox', { name: 'Value' }).click();
  await userEvent.keyboard('Hi {{{{contact:first_name}}');
  await vi.waitFor(() =>
    expect(sure(saved?.steps[0]).settings).toMatchObject({
      changes: [
        {
          ...{ field: 'level', how: 'text' },
          text: [{ text: 'Hi ' }, { type: 'field', field: 'contact:first_name' }],
        },
      ],
    }),
  );
});

test('the cursor stays where someone types a note', async () => {
  await open({ steps: [act('one', 'note', { text: [] })] });
  await userEvent.click(at('one'));
  await page.getByRole('textbox', { name: 'Note' }).click();
  await userEvent.keyboard('Hello there');
  await vi.waitFor(() =>
    expect(sure(saved?.steps[0]).settings).toEqual({
      text: [{ type: 'text', text: 'Hello there' }],
    }),
  );
});

const spam: CampaignStep[] = [
  { id: 'later', type: 'wait', settings: day },
  { id: 'tell', type: 'colleague', settings: { to: 'user', user: 'bo', text: [], language: 'en' } },
];

test('someone turns the route for suspected spam on, and off again', async () => {
  await open();
  at('start').click();
  await page.getByText('Advanced', { exact: true }).click();
  await page.getByRole('switch', { name: 'Route for suspected spam' }).click();
  await expect.element(page.getByRole('listitem', { name: 'Suspected spam' })).toBeVisible();
  expect(order()).toEqual(['one', 'two', 'three']);
  await vi.waitFor(() => expect(saved).toMatchObject({ steps: usual, spam: [] }));
  await page.getByRole('switch', { name: 'Route for suspected spam' }).click();
  await vi.waitFor(() => expect(saved).not.toHaveProperty('spam'));
  expect(sure(saved).steps).toEqual(usual);
});

test('steps on the route go away with it, until someone undoes that', async () => {
  await open({ spam });
  at('start').click();
  await page.getByRole('switch', { name: 'Route for suspected spam' }).click();
  expect(order()).toEqual(['one', 'two', 'three']);
  await page.getByRole('button', { name: 'Undo' }).last().click();
  expect(order()).toEqual(['one', 'two', 'three', 'later', 'tell']);
});

test('the route only takes steps that work without a contact', async () => {
  await open({ spam });
  await page.getByRole('button', { name: /Add a step on the path .*Suspected spam/ }).click();
  const names = [...document.querySelectorAll(':popover-open [role=menuitem]')].map(
    (one) => one.textContent,
  );
  expect(names).toEqual(['Wait', 'Split on data', 'Tell a colleague', 'Tell a system']);
  await userEvent.keyboard('{Escape}');
  // An email cannot go there, not with the keyboard either.
  at('one').focus();
  await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}');
  expect(order()).toEqual(['one', 'two', 'three', 'later', 'tell']);
  await expect.element(page.getByText(/Suspected spam has no contact/)).toBeVisible();
  // A wait can.
  at('two').focus();
  await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}');
  expect(order()).toEqual(['one', 'three', 'later', 'two', 'tell']);
});

test('the keyboard goes from one route to the other, and nothing comes before the start', async () => {
  await open({ spam });
  at('one').focus();
  await userEvent.keyboard('{Alt>}{ArrowLeft}{/Alt}');
  expect(order()[0]).toBe('one');
  await userEvent.keyboard('{ArrowLeft}');
  expect(focused()).toBe('start');
  await userEvent.keyboard('{End}');
  expect(focused()).toBe('tell');
  await userEvent.keyboard('{ArrowUp}');
  expect(['one', 'two', 'three']).toContain(focused());
});

test('a message about suspected spam cannot go to an owner', async () => {
  await open({ spam });
  at('tell').click();
  await page.getByRole('combobox', { name: 'Who gets the email' }).click();
  const options = [...document.querySelectorAll(':popover-open [role=option]')];
  expect(options.map(({ textContent }) => textContent)).toEqual(['A colleague', 'Another address']);
});

test('in the list, both routes are there too', async () => {
  await open({ spam, size: [390, 844] });
  await expect.element(page.getByRole('listitem', { name: 'Suspected spam' })).toBeVisible();
  expect(order()).toEqual(['one', 'two', 'three', 'later', 'tell']);
});

const response: CampaignStep[] = [
  email('one'),
  { id: 'two', type: 'wait', settings: day },
  {
    ...{ id: 'three', type: 'response' },
    settings: { paths: [{ id: 'first', did: 'clicked' }] },
    paths: [
      { id: 'first', steps: [] },
      { id: 'else', steps: [] },
    ],
  },
];

test('a split on an email asks what someone did, and with which link', async () => {
  await open({ steps: response });
  at('three').click();
  const panel = page.getByRole('group', { name: 'Split on an email' });
  await panel.getByRole('combobox', { name: 'Which email' }).click();
  await page.getByRole('option', { name: 'Your brochure' }).click();
  await panel.getByRole('combobox', { name: 'What someone did' }).click();
  await page.getByRole('option', { name: 'Clicked a certain link' }).click();
  await panel.getByRole('button', { name: /^Link/ }).click();
  await page.getByRole('option', { name: 'https://school.example/pottery' }).click();
  await vi.waitFor(() =>
    expect(saved?.steps[2]?.settings).toEqual({
      step: 'one',
      paths: [{ id: 'first', did: 'link', link: 'https://school.example/pottery' }],
    }),
  );
  await expect.element(page.getByText('Clicked \u2068/pottery\u2069').first()).toBeVisible();
});

test('without an email before it, a split on an email says so', async () => {
  await open({ steps: [sure(response[1]), sure(response[2])] });
  at('three').click();
  await expect.element(page.getByText(/^Add a step with an email before this one/)).toBeVisible();
});

test('someone chooses what to wait for, and what has to be the same', async () => {
  const until: CampaignStep = {
    ...{ id: 'until', type: 'until' },
    settings: { for: 'email', did: 'clicked', amount: 3, unit: 'days' },
    paths: [
      { id: 'happened', steps: [] },
      { id: 'else', steps: [email('late')] },
    ],
  };
  await open({ steps: [until] });
  at('until').click();
  const panel = page.getByRole('group', { name: 'Wait until', exact: true });
  const what = panel.getByRole('combobox', { name: 'Wait until' });
  await what.click();
  await page.getByRole('option', { name: 'Someone sends a form' }).click();
  await panel.getByRole('button', { name: /^Form/ }).click();
  await page.getByRole('option', { name: 'Request a brochure' }).click();
  await panel.getByRole('button', { name: 'Add what is the same' }).click();
  await panel.getByRole('combobox', { name: 'What they fill in' }).click();
  await page.getByRole('option', { name: 'First lesson' }).click();
  await panel.getByRole('combobox', { name: 'Is the same as' }).click();
  await page.getByRole('option', { name: 'First lesson' }).click();
  const limit = { amount: 3, unit: 'days' };
  const same = [{ value: 'start', as: 'entry:start' }];
  await vi.waitFor(() =>
    expect(saved?.steps[0]).toMatchObject({
      settings: { for: 'form', form: 'brochure', same, ...limit },
      paths: [{ id: 'happened' }, { id: 'else', steps: [{ id: 'late' }] }],
    }),
  );
  await what.click();
  await page.getByRole('option', { name: 'Someone orders' }).click();
  await vi.waitFor(() =>
    expect(saved?.steps[0]?.settings).toEqual({
      ...{ for: 'plugin', start: 'shop:ordered', pluginName: 'Shop', ...limit },
    }),
  );
});

test('someone chooses the page to wait for', async () => {
  const until: CampaignStep = {
    ...{ id: 'until', type: 'until' },
    settings: { for: 'email', did: 'clicked', amount: 3, unit: 'days' },
    paths: [
      { id: 'happened', steps: [] },
      { id: 'else', steps: [email('late')] },
    ],
  };
  await open({ steps: [until] });
  at('until').click();
  const panel = page.getByRole('group', { name: 'Wait until', exact: true });
  await panel.getByRole('combobox', { name: 'Wait until' }).click();
  await page.getByRole('option', { name: 'Someone visits a page' }).click();
  await panel.getByRole('combobox', { name: 'Page' }).click();
  await page.getByRole('option', { name: 'The address starts with' }).click();
  await panel.getByRole('textbox', { name: 'Address' }).fill('/pricing');
  await vi.waitFor(() =>
    expect(saved?.steps[0]?.settings).toEqual({
      ...{ for: 'page', is: 'starts', page: '/pricing', amount: 3, unit: 'days' },
    }),
  );
  await expect
    .element(page.getByText('Visits a page that starts with ⁨/pricing⁩').first())
    .toBeVisible();
});

test('a live campaign shows what came of each step, and who is there', async () => {
  looked.length = 0;
  await open({ state: isLive });
  await expect.element(page.getByText('58% opened')).toBeVisible();
  await expect.element(page.getByText('40 waiting')).toBeVisible();
  await at('one').click();
  await expect
    .element(page.getByText('waiting, because they reached the frequency limit'))
    .toBeVisible();
  await at('two').click();
  await expect.element(page.getByRole('link', { name: 'Ada Jansen' })).toBeVisible();
  expect(looked.at(-1)).toContain('step=two');
  await page.getByRole('button', { name: '7 days' }).click();
  await vi.waitFor(() =>
    expect(looked.some((path) => path.includes('/results?version=2&days=7'))).toBe(true),
  );
});

test('an address with a step opens it, until someone chooses another version', async () => {
  const router = await open({ state: isLive, search: '?version=2&step=two' });
  await expect.element(page.getByText('Ada Jansen')).toBeVisible();
  expect(looked.at(-1)).toContain('step=two');
  expect(at('two').getAttribute('aria-pressed') ?? at('two').ariaExpanded).toBe('true');
  expect(focused()).toBe('two');
  await page.getByRole('button', { name: 'Draft' }).click();
  await vi.waitFor(() => expect(router.state.location.search).toBe('?version=draft'));
});

test('a step far away comes out from under the settings', async () => {
  const live = Array.from({ length: 9 }, (_, index) => email(`far-${index}`));
  await open({ state: isLive, live, search: '?version=2&step=far-8' });
  await vi.waitFor(() => {
    const step = at('far-8').getBoundingClientRect();
    const seen = document.elementFromPoint(step.right - 5, step.top + step.height / 2);
    expect(at('far-8').contains(seen)).toBe(true);
  });
});

test('someone finds a person and who left', async () => {
  await open({ state: isLive });
  await page.getByRole('button', { name: 'Who left, and where' }).click();
  await expect.element(page.getByText('Went through the whole campaign')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).last().click();
  await page.getByRole('button', { name: 'Find a person' }).click();
  await page.getByRole('dialog').getByLabelText('Contact').first().click();
  await page.getByRole('option', { name: /Ada/ }).click();
  await expect.element(page.getByText('The brochure')).toBeVisible();
  await expect.element(page.getByText(/Reached the frequency limit, so waits until/)).toBeVisible();
});

test('without the permission for contacts, there are numbers and no names', async () => {
  await open({ state: isLive, may: (permission) => permission !== 'contacts.view' });
  await expect.element(page.getByText('58% opened')).toBeVisible();
  await at('two').click();
  expect(page.getByRole('button', { name: 'People' }).query()).toBeNull();
  expect(page.getByRole('button', { name: 'Find a person' }).query()).toBeNull();
  expect(page.getByRole('link', { name: 'Ada Jansen' }).query()).toBeNull();
});

test('a step changes scores, and says by how much', async () => {
  await open({ steps: [act('one', 'score', { changes: [] })] });
  await userEvent.click(at('one'));
  await page.getByRole('combobox', { name: 'Score' }).click();
  await page.getByRole('option', { name: 'Donor' }).click();
  await page.getByRole('combobox', { name: 'What to do' }).click();
  await page.getByRole('option', { name: 'Take away' }).click();
  await page.getByRole('spinbutton', { name: 'Points' }).fill('5');
  await vi.waitFor(() =>
    expect(sure(saved?.steps[0]).settings).toEqual({
      changes: [{ score: donor, way: 'take', points: 5 }],
    }),
  );
  expect(at('one').textContent).toContain('\u2066-5\u2069 ⁨Donor⁩');
});
