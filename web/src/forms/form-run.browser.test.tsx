import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import layout from '../../../server/src/form-layout.css?raw';
import source from '../../../server/src/form-run.js?raw';
import { sure } from '../sure.ts';

/** The script in a published form, in a real browser. */
interface Way {
  canFetch: boolean;
  read: (html: string) => Element;
  leave: (page: string) => void;
  goUp: () => void;
}
declare global {
  interface Window {
    runForm?: (main: Element, way: Way) => void;
  }
}

const form = (name: string) => `<form action="/f/one" data-puzzle="a" data-failed="Not sent">
<input type="hidden" name="_token"><input type="hidden" name="_proof">
<div class="vf-wrong" tabindex="-1" data-failed hidden></div>
<div class="vf-block"><label>Name <input class="vf-field" id="q-name" name="name" value="${name}"></label></div>
<div class="vf-block vf-buttons"><button class="vf-send">Send</button></div>
</form>`;

afterEach(() => {
  document.querySelector('main')?.remove();
  style.remove();
  delete window.runForm;
  vi.restoreAllMocks();
});

/** Starts the script on a form, and gives what ends the sending. */
function start(html: string) {
  const main = document.body.appendChild(document.createElement('main'));
  main.className = 'vocator-form';
  main.innerHTML = html;
  style.textContent = layout;
  document.head.append(style);
  const answers: { resolve: (response: Response) => void; reject: (error: Error) => void }[] = [];
  const sent = vi
    .spyOn(window, 'fetch')
    .mockImplementation(() => new Promise((resolve, reject) => answers.push({ resolve, reject })));
  const read = (html: string) => {
    const place = document.createElement('main');
    place.innerHTML = html;
    return place;
  };
  const script = document.createElement('script');
  script.textContent = `(() => { const isMatch = () => true\n${source}\nwindow.runForm = runForm })()`;
  document.head.append(script);
  sure(window.runForm)(main, { canFetch: true, read, leave: () => {}, goUp: () => {} });
  const answer = (html: string) =>
    sure(answers.at(-1)).resolve(new Response(JSON.stringify({ html })));
  const fail = () => sure(answers.at(-1)).reject(new Error('Offline'));
  const bodies = () => sent.mock.calls.map(([, init]) => init?.body as URLSearchParams);
  return { main, sent, bodies, answer, fail };
}
const style = document.createElement('style');
const field = () => sure(document.querySelector<HTMLInputElement>('[name=name]'));

test('a form that is being sent shows it, and nobody can click in it or send it again', async () => {
  const { main, sent, fail } = start(
    `${form('')}<div class="vf-sending"><div><p role="status" data-text="Please wait"></p></div></div>`,
  );
  await page.getByLabelText('Name').fill('Anna');
  await userEvent.keyboard('{Enter}');
  await vi.waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
  await expect.element(page.getByRole('status')).toHaveTextContent('Please wait');
  const button = page.getByRole('button', { name: 'Send' });
  await expect.element(button).toHaveAttribute('aria-disabled', 'true');
  expect(getComputedStyle(button.element(), '::after').animationName).toBe('vf-turn');
  const { left, top } = field().getBoundingClientRect();
  expect(document.elementFromPoint(left + 5, top + 5)?.closest('form')).toBeNull();
  await userEvent.keyboard('{Enter}');
  expect(sent).toHaveBeenCalledTimes(1);

  // It did not work, so someone can try again.
  fail();
  await expect.element(page.getByText('Not sent')).toHaveFocus();
  expect(main.hasAttribute('data-sending')).toBe(false);
  await expect.element(page.getByRole('status')).toHaveTextContent('');
  await button.click();
  await vi.waitFor(() => expect(sent).toHaveBeenCalledTimes(2));
});

test('what someone types while a form is being sent stays, but does not go along', async () => {
  const { sent, bodies, answer, fail } = start(form(''));
  await page.getByLabelText('Name').fill('Anna');
  await userEvent.keyboard('{Enter}');
  await vi.waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
  await userEvent.keyboard(' Clark');
  expect(field().value).toBe('Anna');
  field().focus();
  await userEvent.keyboard('{End} Bell');
  expect(bodies()[0]?.get('name')).toBe('Anna');
  fail();
  await expect.element(page.getByText('Not sent')).toHaveFocus();
  expect(field().value).toBe('Anna Bell');

  await page.getByRole('button', { name: 'Send' }).click();
  await vi.waitFor(() => expect(sent).toHaveBeenCalledTimes(2));
  field().value = 'Anna Belle';
  // The form comes back with a mistake in another answer.
  answer(form('Anna Bell'));
  await vi.waitFor(() => expect(document.querySelector('[data-sending]')).toBeNull());
  expect(field().value).toBe('Anna Belle');
});
