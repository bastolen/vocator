import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import source from '../../../server/src/vo.js?raw';

/** The script that websites load, in a real browser. */
const receiver = 'https://vocator.example.com/vo.js';
const sent = vi.fn<(view: unknown) => void>();
const warned = vi.fn<(...words: unknown[]) => void>();
const { pushState, replaceState } = window.history;
const start = window.location.pathname;
let listeners: (() => void)[] = [];

declare global {
  interface Window {
    vo?: ((...details: unknown[]) => void) & {
      q?: unknown[];
      isVocator?: boolean;
      visitor?: () => string | undefined;
    };
  }
}

beforeEach(() => {
  document.title = 'Pottery';
  const { fetch, addEventListener } = window;
  vi.spyOn(window, 'fetch').mockImplementation(async (url, init) => {
    if (url !== receiver) {
      return fetch(url, init);
    }
    sent(JSON.parse(String(init?.body)));
    return new Response(null, { status: 204 });
  });
  vi.spyOn(window, 'addEventListener').mockImplementation((name: string, work: unknown) => {
    addEventListener.call(window, name, work as EventListener);
    listeners.push(() => window.removeEventListener(name, work as EventListener));
  });
  vi.spyOn(console, 'warn').mockImplementation(warned);
});

afterEach(() => {
  listeners.forEach((stop) => stop());
  listeners = [];
  Object.assign(window.history, { pushState, replaceState });
  window.history.replaceState(null, '', start);
  for (const name of ['vocator_visitor', 'vocator_choice']) {
    document.cookie = `${name}=; path=/; max-age=0`;
  }
  delete window.vo;
  vi.restoreAllMocks();
  sent.mockReset();
  warned.mockReset();
});

const run = (settings: object = {}, data: Record<string, string> = {}) => {
  const script = document.createElement('script');
  Object.assign(script.dataset, data);
  const cookies = { visitor: 'vocator_visitor', choice: 'vocator_choice' };
  const all = JSON.stringify({
    ...{ on: true, mode: 'count', address: receiver, cookies, code: 'vo' },
    ...settings,
  });
  script.textContent = `(() => { const settings = ${all}\n${source}\n})()`;
  document.head.append(script);
  script.remove();
};
const vo = (...details: unknown[]) => window.vo?.(...details);
const views = () => sent.mock.calls.map(([view]) => view);

test('sends the page itself, and then each page that the website shows without loading', async () => {
  run();
  expect(views()).toEqual([{ type: 'view', title: 'Pottery', address: start, automatic: true }]);
  window.history.pushState(null, '', '/courses?email=nina@example.com');
  document.title = 'Courses';
  await vi.waitFor(() => expect(sent).toHaveBeenCalledTimes(2));
  expect(views()[1]).toEqual({
    ...{ type: 'view', title: 'Courses', address: '/courses', automatic: true },
  });
  // The same page with something else after the question mark is no new view.
  window.history.replaceState(null, '', '/courses?page=2');
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(sent).toHaveBeenCalledTimes(2);
});

test('does what the page asked before the script was there', () => {
  const q = [
    ['view', { address: '/order/step-2?name=Nina', title: 'Your details' }],
    ['dance', {}],
    ['mode', 'sometimes'],
  ];
  window.vo = Object.assign(() => {}, { q });
  run();
  expect(views()[0]).toEqual({ type: 'view', title: 'Your details', address: '/order/step-2' });
  expect(sent).toHaveBeenCalledTimes(2);
  expect(warned).toHaveBeenCalledTimes(2);
  // A second script on the page does nothing.
  run();
  expect(sent).toHaveBeenCalledTimes(2);
});

test('waits while nothing may count, and sends it once that is allowed', () => {
  run({ mode: 'off' });
  vo('view', { title: 'Later' });
  expect(sent).not.toHaveBeenCalled();
  vo('mode', 'count');
  expect(sent).toHaveBeenCalledTimes(2);
  vo('mode', 'off');
  vo('view');
  expect(sent).toHaveBeenCalledTimes(2);
  // The next page still knows it, whatever the settings say.
  delete window.vo;
  run({ mode: 'count' });
  expect(sent).toHaveBeenCalledTimes(2);
});

const cookie = (name: string) =>
  document.cookie
    .split('; ')
    .find((one) => one.startsWith(`${name}=`))
    ?.split('=')[1];

test('follows someone who agrees, from the page that is open, until they withdraw it', () => {
  run();
  expect(cookie('vocator_visitor')).toBeUndefined();
  expect(cookie('vocator_choice')).toBeUndefined();
  vo('mode', 'follow');
  const visitor = cookie('vocator_visitor');
  expect(visitor).toMatch(/^[\da-f]{32}$/);
  // This page counted already.
  expect(views()[1]).toMatchObject({ address: start, counted: true, visitor, agreed: true });
  vo('mode', 'follow');
  expect(sent).toHaveBeenCalledTimes(2);
  vo('view', { address: '/next' });
  expect(views()[2]).toMatchObject({ address: '/next', visitor });
  expect(views()[2]).not.toHaveProperty('counted');

  delete window.vo;
  run();
  expect(views()[3]).toMatchObject({ address: start, visitor, agreed: true });

  vo('mode', 'count');
  expect(views()[4]).toEqual({ type: 'withdraw', visitor });
  expect(cookie('vocator_visitor')).toBeUndefined();
  vo('view');
  expect(views()[5]).not.toHaveProperty('visitor');
  vo('mode', 'follow');
  expect(cookie('vocator_visitor')).not.toBe(visitor);
});

test('a browser that asks not to be followed is not, unless the person agrees', () => {
  const signal = vi.spyOn(navigator, 'doNotTrack', 'get').mockReturnValue('1');
  run({ mode: 'follow' });
  expect(views()[0]).not.toHaveProperty('visitor');
  vo('mode', 'follow');
  expect(views()[1]).toHaveProperty('visitor');
  vo('mode', 'count');
  signal.mockRestore();
});

test('follows without asking when the settings say so, and stops when they change', () => {
  vi.spyOn(navigator, 'doNotTrack', 'get').mockReturnValue(null);
  run({ mode: 'follow' });
  expect(views()[0]).toMatchObject({ agreed: false, visitor: cookie('vocator_visitor') });
  delete window.vo;
  run();
  expect(cookie('vocator_visitor')).toBeUndefined();
  expect(views()[1]).not.toHaveProperty('visitor');
});

test('only counts in a browser that keeps no cookies', () => {
  vi.spyOn(document, 'cookie', 'get').mockReturnValue('');
  run();
  vo('mode', 'follow');
  vo('view');
  expect(views().filter((view) => Object.hasOwn(Object(view), 'visitor'))).toEqual([]);
  expect(sent).toHaveBeenCalledTimes(2);
});

test('sends nothing for a page that Vocator counted, or while website tracking is off', () => {
  run({}, { counted: '' });
  expect(sent).not.toHaveBeenCalled();
  vo('view');
  expect(sent).toHaveBeenCalledTimes(1);
  delete window.vo;
  run({ on: false });
  vo('view');
  expect(sent).toHaveBeenCalledTimes(1);
});

test('says where someone came from, only for someone whom it follows', () => {
  window.history.replaceState(null, '', '/spring?utm_campaign=Open+day&email=x@example.com');
  vi.spyOn(document, 'referrer', 'get').mockReturnValue('https://www.google.com/search?q=secret');
  run();
  expect(views()[0]).not.toHaveProperty('utm');
  expect(views()[0]).not.toHaveProperty('source');
  vo('mode', 'follow');
  const origin = { source: 'www.google.com', utm: { utm_campaign: 'Open day' } };
  expect(views()[1]).toMatchObject({ address: '/spring', ...origin });
  expect(JSON.stringify(views())).not.toMatch(/secret|x@example/);
  vo('view', { address: '/step-1' });
  expect(views()[2]).toMatchObject(origin);
  vo('view', { address: '/step-2' });
  expect(views()[3]).not.toHaveProperty('source');
});

test('takes the code of an email out of the address, and sends it once it may', () => {
  const code = 'a'.repeat(32);
  window.history.replaceState({ step: 1 }, '', `/offer?a=1%2F2&vo=${code}&b#part`);
  run();
  expect(location.href).toMatch(/\/offer\?a=1%2F2&b#part$/);
  expect(window.history.state).toEqual({ step: 1 });
  expect(JSON.stringify(views())).not.toContain(code);
  vo('mode', 'follow');
  expect(views()[1]).toMatchObject({ code });
  vo('view', { address: '/next' });
  expect(views()[2]).not.toHaveProperty('code');
});

test('tells the forms of Vocator who it is, only for someone whom it follows', () => {
  run();
  const visitor = () => window.vo?.visitor?.();
  expect(visitor()).toBeUndefined();
  vo('mode', 'follow');
  expect(visitor()).toMatch(/^[\da-f]{32}$/);
  vo('mode', 'count');
  expect(visitor()).toBeUndefined();
});
