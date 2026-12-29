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
    vo?: ((...details: unknown[]) => void) & { q?: unknown[]; isVocator?: boolean };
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
  delete window.vo;
  vi.restoreAllMocks();
  sent.mockReset();
  warned.mockReset();
});

const run = (settings: object = {}, data: Record<string, string> = {}) => {
  const script = document.createElement('script');
  Object.assign(script.dataset, data);
  const all = JSON.stringify({ on: true, mode: 'count', address: receiver, ...settings });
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
