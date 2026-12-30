import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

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
<div class="vf-block"><label>Name <input name="name" value="${name}"></label></div>
<div class="vf-block vf-buttons"><button class="vf-send">Send</button></div>
</form>`;

afterEach(() => {
  document.querySelector('main')?.remove();
  delete window.runForm;
  vi.restoreAllMocks();
});

test('nobody can type in a form while it is being sent, because that would get lost', async () => {
  const main = document.body.appendChild(document.createElement('main'));
  main.innerHTML = form('');
  let fail = () => {};
  const sent = vi
    .spyOn(window, 'fetch')
    .mockImplementation(
      () => new Promise((_, reject) => (fail = () => reject(new Error('Offline')))),
    );
  const read = (html: string) => {
    const place = document.createElement('main');
    place.innerHTML = html;
    return place;
  };
  const script = document.createElement('script');
  script.textContent = `(() => { const isMatch = () => true\n${source}\nwindow.runForm = runForm })()`;
  document.head.append(script);
  sure(window.runForm)(main, { canFetch: true, read, leave: () => {}, goUp: () => {} });

  const name = page.getByLabelText('Name');
  await name.fill('Anna');
  await userEvent.keyboard('{Enter}');
  await vi.waitFor(() => expect(sent).toHaveBeenCalled());
  await userEvent.keyboard(' Bell');
  const field = sure(main.querySelector<HTMLInputElement>('[name=name]'));
  expect(field.value).toBe('Anna');

  // It did not work, so someone can go on.
  fail();
  await expect.element(page.getByText('Not sent')).toHaveFocus();
  await name.click();
  await userEvent.keyboard('{End} Bell');
  expect(field.value).toBe('Anna Bell');
});
