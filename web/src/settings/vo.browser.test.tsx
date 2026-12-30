import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';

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
  vi.spyOn(window, 'addEventListener').mockImplementation(
    (name: string, work: unknown, how?: unknown) => {
      addEventListener.call(window, name, work as EventListener, how as boolean);
      listeners.push(() => window.removeEventListener(name, work as EventListener, how as boolean));
    },
  );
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
  const notices = { bottom: true, links: true, downloads: true, searches: true };
  const all = JSON.stringify({
    ...{
      on: true,
      mode: 'count',
      address: receiver,
      pages: receiver,
      cookies,
      notices,
      code: 'vo',
      websites: [],
    },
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

/** Safari does not have this at all, so a spy cannot replace it. */
function doNotTrack(value: string | null) {
  Object.defineProperty(navigator, 'doNotTrack', { configurable: true, value });
  onTestFinished(() => void Reflect.deleteProperty(navigator, 'doNotTrack'));
}

test('a browser that asks not to be followed is not, unless the person agrees', () => {
  doNotTrack('1');
  run({ mode: 'follow' });
  expect(views()[0]).not.toHaveProperty('visitor');
  vo('mode', 'follow');
  expect(views()[1]).toHaveProperty('visitor');
  vo('mode', 'count');
});

test('follows without asking when the settings say so, and stops when they change', () => {
  doNotTrack(null);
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

const events = () =>
  (views() as Record<string, unknown>[]).flatMap(({ type, kind, name, details }) =>
    type === 'event' ? [[kind, name, details].filter((part) => part !== undefined)] : [],
  );
/** Adds something to the page for one test. */
function show(html: string) {
  const place = document.createElement('div');
  place.innerHTML = html;
  place.addEventListener('click', (event) => event.preventDefault());
  document.body.append(place);
  onTestFinished(() => place.remove());
  return (id: string) => place.querySelector<HTMLElement>(`#${id}`);
}

test('sends an event of the website with its values, only for someone whom it follows', async () => {
  window.vo = Object.assign(() => {}, {
    // Someone can agree just after the event.
    q: [
      ['event', 'signed up', { plan: 'Pro', seats: 3, coupon: undefined }],
      ['mode', 'follow'],
    ],
  });
  run();
  await vi.waitFor(() =>
    expect(events()).toEqual([['event', 'signed up', { plan: 'Pro', seats: '3' }]]),
  );
  expect(views().at(-1)).toMatchObject({
    ...{ address: start, agreed: true, visitor: cookie('vocator_visitor') },
  });
  vo('mode', 'count');
  vo('event', 'left');
  await Promise.resolve();
  expect(events()).toHaveLength(1);
});

test('notices links to other websites and downloads, without what is after the question mark', () => {
  const at = show(`
    <a id="other" href="https://shop.example.org/mugs?email=x@example.com"><b id="inside">Shop</b></a>
    <a id="file" href="/files/brochure.PDF?key=1">Brochure</a>
    <a id="named" href="/export" download>Export</a>
    <a id="own" href="/courses">Courses</a>
    <a id="mail" href="mailto:x@example.com">Mail</a>`);
  const press = (id: string) => at(id)?.click();
  run();
  press('other');
  expect(events()).toEqual([]);
  vo('mode', 'follow');
  ['inside', 'file', 'named', 'own', 'mail'].forEach(press);
  const { host } = window.location;
  expect(events()).toEqual([
    ['link', 'shop.example.org/mugs'],
    ['download', `${host}/files/brochure.PDF`],
    ['download', `${host}/export`],
  ]);
  expect(JSON.stringify(views())).not.toContain('x@example');
});

test('notices nothing that is off in the settings', () => {
  const at = show(`
    <a id="other" href="https://shop.example.org/mugs">Shop</a>
    <a id="file" href="/files/brochure.pdf">Brochure</a>`);
  window.history.replaceState(null, '', '/find?q=mugs');
  run({ notices: {} });
  vo('mode', 'follow');
  at('other')?.click();
  at('file')?.click();
  expect(events()).toEqual([]);
});

test('notices once per page that someone came to the bottom', async () => {
  show('<div style="height: 5000px"></div>');
  run();
  vo('mode', 'follow');
  window.scrollTo(0, 100);
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(events()).toEqual([]);
  window.scrollTo(0, 5000);
  await vi.waitFor(() => expect(events()).toEqual([['bottom']]));
  window.scrollTo(0, 0);
  await new Promise((resolve) => setTimeout(resolve, 100));
  window.scrollTo(0, 5000);
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(events()).toHaveLength(1);
});

test('notices a search, and only says for what when the settings allow it', async () => {
  document.cookie = 'vocator_choice=follow; path=/';
  window.history.replaceState(null, '', '/find?q=blue+mugs');
  run();
  await vi.waitFor(() => expect(events()).toEqual([['search']]));
  // The same words on another page of results are no new search.
  window.history.pushState(null, '', '/find?q=blue+mugs&page=2');
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(events()).toHaveLength(1);
  delete window.vo;
  Object.assign(window.history, { pushState, replaceState });
  run({ notices: { searches: true, searchWords: true } });
  await vi.waitFor(() => expect(events().at(-1)).toEqual(['search', 'blue mugs']));
});

test('takes a visitor along to another website of ours, and to a landing page', () => {
  const at = show(`
    <a id="other" href="https://shop.example.org/mugs?size=1#top">Shop</a>
    <a id="landing" href="https://vocator.example.com/spring">Spring</a>
    <a id="stranger" href="https://elsewhere.example/">Elsewhere</a>`);
  const hrefs: string[] = [];
  const press = (id: string) => {
    const link = at(id) as HTMLAnchorElement;
    link.addEventListener('click', () => hrefs.push(link.href), { once: true });
    link.click();
  };
  run({ notices: {}, websites: ['example.org'] });
  press('other');
  expect(hrefs.pop()).toBe('https://shop.example.org/mugs?size=1#top');
  vo('mode', 'follow');
  press('other');
  const [, code] =
    /^https:\/\/shop\.example\.org\/mugs\?size=1&vo=([\w-]{32})#top$/.exec(hrefs[0] ?? '') ?? [];
  expect(views().at(-1)).toEqual({ type: 'leave', visitor: cookie('vocator_visitor'), code });
  press('landing');
  expect(hrefs[1]).toMatch(/^https:\/\/vocator\.example\.com\/spring\?vo=[\w-]{32}$/);
  press('stranger');
  expect(hrefs[2]).toBe('https://elsewhere.example/');
});

test('the page is as it was after a click on such a link', async () => {
  const at = show('<a id="other" href="https://shop.example.org/mugs">Shop</a>');
  run({ websites: ['example.org'] });
  vo('mode', 'follow');
  at('other')?.click();
  await vi.waitFor(() =>
    expect(at('other')?.getAttribute('href')).toBe('https://shop.example.org/mugs'),
  );
});

test('a landing page takes over the answer from the website that someone came from', async () => {
  const code = 'b'.repeat(32);
  const address = `${window.location.origin}/vo.js`;
  let agreed = false;
  vi.mocked(window.fetch).mockImplementation(async (_url, init) => {
    const message = JSON.parse(String(init?.body));
    sent(message);
    return message.type === 'arrive'
      ? Response.json({ agreed })
      : new Response(null, { status: 204 });
  });
  window.history.replaceState(null, '', `/spring?vo=${code}`);
  run({ address }, { counted: '' });
  await vi.waitFor(() => expect(views()).toEqual([{ type: 'arrive', code }]));
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(cookie('vocator_visitor')).toBeUndefined();

  delete window.vo;
  Object.assign(window.history, { pushState, replaceState });
  agreed = true;
  window.history.replaceState(null, '', `/spring?vo=${code}`);
  run({ address }, { counted: '' });
  await vi.waitFor(() =>
    expect(views().at(-1)).toMatchObject({ type: 'view', code, agreed: true, counted: true }),
  );
});

test('tells who signed in, once the page may follow them', async () => {
  run();
  vo('identify', { email: 'eva@example.com' });
  expect(warned).toHaveBeenCalledOnce();
  vo('identify', '{"externalId":"10442"}', 'abc');
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(views().at(-1)).toMatchObject({ type: 'view' });
  vo('mode', 'follow');
  const told = () => views().filter((view) => (view as { type: string }).type === 'identify');
  await vi.waitFor(() => expect(told()).toHaveLength(1));
  expect(told()[0]).toEqual({
    ...{ type: 'identify', person: '{"externalId":"10442"}', signature: 'abc', agreed: true },
    visitor: window.vo?.visitor?.(),
  });
  // Once for each page.
  vo('mode', 'follow');
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(told()).toHaveLength(1);
});
