import { StrictMode, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider, Page } from '@vocator/ui-kit';

import {
  formAfter,
  formTexts,
  questionsIn,
  standardFields,
  type FormBlock,
  type FormContent,
  type FormField,
  type Question,
} from '../../../server/src/form-content.ts';
import '../style.css';
import { sure } from '../sure.ts';
import { FormEditor } from './form-editor.tsx';
import { FormFieldsContext } from './use-form-fields.ts';

const course: FormField = {
  ...{ name: 'course', title: 'Course', type: 'choice', sensitive: false },
  options: [{ label: 'Clay', value: 'clay' }],
};
const fields = { fields: [...standardFields, course], countries: ['NL', 'BE'] };
const first: FormBlock[] = [
  { id: 'name', type: 'text', title: 'Name', name: 'name' },
  { id: 'email', type: 'email', title: 'Email', name: 'email', field: 'email' },
  {
    ...{ id: 'course', type: 'dropdown', title: 'Course', name: 'course', field: 'course' },
    options: [
      { label: 'Clay', value: 'clay' },
      { label: 'Wood', value: 'Wood' },
    ],
  },
];
const choices = {
  segments: [{ id: 'news', name: 'Newsletter' }],
  ...{ tags: ['Fair'], colleagues: [{ id: 'bo', name: 'Bo' }] },
  emails: [{ id: 'thanks', name: 'Thanks' }],
};
let now: FormContent;
const user = { may: () => true } as unknown as CurrentUser;

function Screen({
  published,
  blocks,
}: {
  published: ReadonlyMap<string, Question>;
  blocks: FormBlock[];
}) {
  const [content, setContent] = useState<FormContent>({
    ...{ format: 1, blocks, texts: formTexts.en, after: formAfter.en },
  });
  now = content;
  return (
    <div data-app className="flex min-h-screen flex-col">
      <Page compact title="A form">
        <FormEditor
          content={content}
          published={published}
          onChange={(made) => setContent({ ...content, ...made })}
          problems={[]}
          say={() => ''}
          go={useRef(() => {})}
        />
      </Page>
    </div>
  );
}

let stop = () => {};
beforeEach(() => page.viewport(1512, 900));
afterEach(() => stop());

async function open(published: ReadonlyMap<string, Question> = new Map(), blocks = first) {
  vi.spyOn(window, 'fetch').mockImplementation(async (url) => {
    const path = String(url);
    return Response.json(path.endsWith('/action-choices') ? choices : []);
  });
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <StrictMode>
      <LanguageProvider>
        <MemoryRouter>
          <UserContext value={user}>
            <FormFieldsContext value={fields}>
              <Screen {...{ published, blocks }} />
            </FormFieldsContext>
          </UserContext>
        </MemoryRouter>
      </LanguageProvider>
    </StrictMode>,
  );
  stop = () => {
    root.unmount();
    place.remove();
    vi.restoreAllMocks();
  };
  await vi.waitFor(() =>
    expect(document.querySelectorAll('[data-block]')).toHaveLength(blocks.length),
  );
}

const find = (selector: string) => sure(document.querySelector<HTMLElement>(selector));
const ids = () => now.blocks.map(({ id }) => id);
const nameOf = (id: string) => questionsIn(now.blocks).find((block) => block.id === id)?.name;

test('someone adds a question and types its title, and Undo takes it away', async () => {
  await open();
  await page.getByRole('button', { name: 'Long text' }).click();
  await vi.waitFor(() => expect(document.activeElement?.matches('.tiptap')).toBe(true));
  await userEvent.keyboard('Your message');
  await vi.waitFor(() =>
    expect(now.blocks.at(-1)).toMatchObject({
      ...{ type: 'long-text', title: 'Your message', name: 'your_message' },
    }),
  );
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  expect(ids()).toEqual(['name', 'email', 'course']);
});

test('the keyboard moves, copies, deletes and brings back a question', async () => {
  await open();
  find('[data-block="email"]').focus();
  await userEvent.keyboard('{Alt>}{ArrowUp}{/Alt}');
  await vi.waitFor(() => expect(ids()).toEqual(['email', 'name', 'course']));
  expect(document.activeElement).toBe(find('[data-block="email"]'));
  await userEvent.keyboard('{Delete}');
  await vi.waitFor(() => expect(ids()).toEqual(['name', 'course']));
  await userEvent.keyboard('{Control>}z{/Control}');
  await vi.waitFor(() => expect(ids()).toEqual(['email', 'name', 'course']));
  find('[data-block="email"]').focus();
  // The hint for the keyboard goes away, and the button has to stay below the mouse.
  await page.getByRole('button', { name: 'Duplicate' }).click({ delay: 100 });
  await vi.waitFor(() => expect(now.blocks).toHaveLength(4));
  expect(now.blocks[1]).toMatchObject({ type: 'email', name: 'email_2' });
  expect(now.blocks[1]).not.toHaveProperty('field');
});

test('the name follows the title until the form is published', async () => {
  await open(new Map([['name', first[0] as Question]]));
  for (const id of ['name', 'email']) {
    find(`[data-block="${id}"]`).focus();
    await userEvent.keyboard('{Enter}Your ');
  }
  await vi.waitFor(() => expect(nameOf('email')).toBe('your_email'));
  expect(nameOf('name')).toBe('name');
  find('[data-block="name"]').focus();
  await page.getByRole('button', { name: 'More settings' }).click();
  const name = page.getByRole('textbox', { name: 'Name', exact: true });
  await expect.element(name).toHaveAttribute('readonly');
});

test('it says which options the contact field has', async () => {
  await open();
  find('[data-block="course"]').focus();
  await page.getByRole('button', { name: 'Edit options' }).click();
  await expect.element(page.getByText('The contact field has this option')).toBeVisible();
  await expect.element(page.getByText('Not in the contact field')).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'Use the options of the contact field' }).click();
  await vi.waitFor(() => expect(now.blocks[2]).toMatchObject({ options: course.options }));
  await page.getByRole('button', { name: 'Edit options' }).click();
  await expect.element(page.getByText('The contact field has this option').first()).toBeVisible();
  expect(page.getByText('Not in the contact field').elements()).toHaveLength(0);
});

test('it warns when visitors fill in an ID', async () => {
  await open();
  find('[data-block="name"]').focus();
  await page.getByRole('button', { name: /^Contact field/ }).click();
  await page.getByRole('option', { name: 'External ID' }).click();
  await vi.waitFor(() => expect(now.blocks[0]).toMatchObject({ field: 'external_id' }));
  await expect
    .element(page.getByText('Visitors can fill in the ID of someone else.'))
    .toBeVisible();
  await page.getByRole('button', { name: /^Contact field/ }).click();
  await page.getByRole('option', { name: 'Vocator ID' }).click();
  await vi.waitFor(() => expect(now.blocks[0]).toMatchObject({ field: 'vocatorId' }));
  await expect.element(page.getByText(/Whoever has the Vocator ID/)).toBeVisible();
});

test('only a consent question can be about marketing emails', async () => {
  const consent = { id: 'news', type: 'consent', title: 'Send me news', name: 'news' } as const;
  await open(new Map(), [...first, consent]);
  find('[data-block="name"]').focus();
  await page.getByRole('button', { name: /^Contact field/ }).click();
  await expect.element(page.getByRole('option', { name: 'First name' })).toBeVisible();
  const option = page.getByRole('option', { name: 'Consent for marketing emails' });
  expect(option.elements()).toHaveLength(0);
  await userEvent.keyboard('{Escape}');
  find('[data-block="news"]').focus();
  await page.getByRole('button', { name: /^Contact field/ }).click();
  await option.click();
  await vi.waitFor(() => expect(now.blocks[3]).toMatchObject({ marketing: true }));
  await expect.element(page.getByText(/ticks this box gets marketing emails again/)).toBeVisible();
  await page.getByRole('button', { name: /^Contact field/ }).click();
  await page.getByRole('option', { name: 'None, only in the entry' }).click();
  await vi.waitFor(() => expect(now.blocks[3]).not.toHaveProperty('marketing', true));
});

test('the texts of the form change next to it, and in a dialog on a phone', async () => {
  await open();
  await page.getByRole('button', { name: 'Submit button: Send' }).click();
  await vi.waitFor(() => expect(document.activeElement).toBe(find('[name="texts-submit"]')));
  await userEvent.fill(find('[name="texts-submit"]'), 'Sign up');
  expect(now.texts.submit).toBe('Sign up');
  await page.viewport(390, 844);
  await page.getByRole('button', { name: 'Submit button: Sign up' }).click();
  await expect.element(page.getByRole('dialog', { name: 'Form settings' })).toBeVisible();
  await vi.waitFor(() => expect(document.activeElement).toBe(find('dialog [name="texts-submit"]')));
});

test('someone writes what visitors see while the form is being sent', async () => {
  await open();
  await page.getByRole('button', { name: 'Submit button: Send' }).click();
  const field = page.getByRole('textbox', { name: 'Text (optional)' });
  await field.fill('Please wait');
  expect(now.sending).toEqual({ text: 'Please wait' });
  await expect
    .element(page.getByRole('group', { name: 'Image above the text (optional)' }))
    .toBeVisible();
  // Without a text and an image, the form only gets darker.
  await field.fill('');
  expect(now.sending).toBeUndefined();
});

test('the messages, and what is hardly ever changed about a question, are in dialogs', async () => {
  await open();
  await page.getByRole('button', { name: 'Edit messages' }).click();
  const messages = page.getByRole('dialog', { name: 'Edit messages' });
  await messages.getByRole('textbox').first().fill('Fill this in, please.');
  expect(Object.values(now.texts)).toContain('Fill this in, please.');
  // The keys in a dialog are not for the form behind it.
  await userEvent.keyboard('{Delete}{Escape}');
  await expect.element(messages).not.toBeInTheDocument();
  expect(ids()).toEqual(['name', 'email', 'course']);

  find('[data-block="name"]').focus();
  await page.getByRole('button', { name: 'More settings' }).click();
  await page.getByRole('textbox', { name: 'Error message' }).fill('Who are you?');
  await page.getByRole('spinbutton', { name: 'Maximum length' }).fill('40');
  await page.getByRole('button', { name: 'Done' }).click();
  expect(now.blocks[0]).toMatchObject({ error: 'Who are you?', maxLength: 40 });
});

test('a group only shows for one answer, also when that option gets another value', async () => {
  await open();
  await page.getByRole('button', { name: 'Group', exact: true }).click();
  await vi.waitFor(() => expect(now.blocks.at(-1)).toMatchObject({ type: 'section', blocks: [] }));
  const group = () => sure(now.blocks.at(-1));
  find(`[data-block="${group().id}"]`).focus();
  await page.getByRole('button', { name: 'Add a condition' }).click();

  const dialog = page.getByRole('dialog', { name: 'Condition' });
  await dialog.getByRole('button', { name: /^What the rule is about/ }).click();
  await page.getByRole('option', { name: 'Course' }).click();
  await dialog.getByRole('button', { name: 'Save' }).click();
  // Not finished, so the form is still the same.
  await expect.element(dialog.getByRole('alert')).toBeVisible();
  expect(group()).not.toHaveProperty('showIf');

  await dialog.getByRole('button', { name: /^Value/ }).click();
  await page.getByText('Wood', { exact: true }).last().click();
  await userEvent.keyboard('{Escape}');
  await dialog.getByRole('button', { name: 'Save' }).click();
  const showIf = (value: string) => ({
    showIf: { match: 'all', rules: [{ on: 'course', is: 'any', value: [value] }] },
  });
  await vi.waitFor(() => expect(group()).toMatchObject(showIf('Wood')));
  expect(find(`[data-block="${group().id}"]`).textContent).toContain('Shows when');

  find('[data-block="course"]').focus();
  await page.getByRole('button', { name: 'Edit options' }).click();
  await page
    .getByRole('textbox', { name: /^Value/ })
    .last()
    .fill('oak');
  await vi.waitFor(() => expect(group()).toMatchObject(showIf('oak')));
});

test('a first question has no condition, and a step says its place', async () => {
  await open();
  find('[data-block="name"]').focus();
  await expect.element(page.getByText(/there is none yet/)).toBeVisible();
  await page.getByRole('button', { name: 'Step break' }).click();
  await vi.waitFor(() => expect(now.blocks[1]).toMatchObject({ type: 'step' }));
  await expect.element(page.getByText('Step 2 of 2')).toBeVisible();
  await expect.element(page.getByText('Everyone gets this step.')).toBeVisible();
});

const labels = () =>
  (now.blocks.find(({ id }) => id === 'course') as { options: { label: string }[] }).options.map(
    ({ label }) => label,
  );
const option = (place: number) =>
  page.getByRole('textbox', { name: `Label of option ${place}`, exact: true });

test('someone types, moves and deletes options on the form', async () => {
  await open();
  find('[data-block="course"]').focus();
  await option(1).click();
  await userEvent.keyboard('{End}{Enter}');
  await expect.element(option(2)).toHaveFocus();
  await userEvent.keyboard('Glass');
  await vi.waitFor(() => expect(labels()).toEqual(['Clay', 'Glass', 'Wood']));
  await userEvent.keyboard('{Alt>}{ArrowUp}{/Alt}');
  await vi.waitFor(() => expect(labels()).toEqual(['Glass', 'Clay', 'Wood']));
  await expect.element(option(1)).toHaveFocus();
  // The question itself stays where it is.
  expect(ids()).toEqual(['name', 'email', 'course']);
  await userEvent.keyboard('{Enter}');
  await expect.element(option(2)).toHaveFocus();
  await userEvent.keyboard('{Backspace}');
  await vi.waitFor(() => expect(labels()).toEqual(['Glass', 'Clay', 'Wood']));
  await expect.element(option(1)).toHaveFocus();
  await page.getByRole('button', { name: 'Delete \u2068Clay\u2069' }).click();
  await vi.waitFor(() => expect(labels()).toEqual(['Glass', 'Wood']));
  await userEvent.keyboard('{Escape}');
  expect(document.activeElement).toBe(find('[data-block="course"]'));
});

test('a long list is folded on the form, and the window has all of it', async () => {
  await open();
  find('[data-block="course"]').focus();
  await page.getByRole('button', { name: 'Edit options' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit options' });
  // Wood is not in the contact field, and has another value than Clay.
  await expect.element(dialog.getByText('Not in the contact field')).toBeVisible();
  await expect.element(dialog.getByLabelText('Value of option 1')).toHaveValue('clay');

  await dialog.getByRole('button', { name: 'Move \u2068Wood\u2069' }).element().focus();
  await userEvent.keyboard('{Enter}{ArrowUp}{Enter}');
  await vi.waitFor(() => expect(labels()).toEqual(['Wood', 'Clay']));
  await vi.waitFor(() =>
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Move \u2068Wood\u2069'),
  );

  await dialog.getByRole('button', { name: 'Paste a list' }).click();
  const list = ['Clay', ...Array.from({ length: 18 }, (_, index) => `Course ${index}`)];
  await dialog.getByRole('textbox', { name: 'Paste a list' }).fill(list.join('\n'));
  await dialog.getByRole('button', { name: 'Add to the options' }).click();
  await vi.waitFor(() => expect(labels()).toHaveLength(20));
  await dialog.getByRole('button', { name: 'Done' }).click();
  find('[data-block="course"]').focus();
  await expect.element(page.getByRole('button', { name: 'All 20 options' })).toBeVisible();
  await expect.element(option(11)).not.toBeInTheDocument();
});

test('someone adds, changes and removes what happens after sending', async () => {
  await open();
  await page.getByRole('button', { name: 'Edit actions' }).click();
  const add = async (kind: string) => {
    await page.getByRole('button', { name: 'Add an action' }).click();
    await page.getByRole('menuitem', { name: kind }).click();
  };
  const save = page.getByRole('button', { name: 'Save' });
  await add('Email a colleague');
  await save.click();
  // Nothing is added before it is complete.
  await expect.element(page.getByText('Fill this in.')).toBeVisible();
  expect(now.actions).toBeUndefined();
  await page.getByRole('combobox', { name: 'Colleague' }).click();
  await page.getByRole('option', { name: 'Bo' }).click();
  await page.getByRole('switch', { name: /Put the answers/ }).click();
  await save.click();
  expect(now.actions).toMatchObject([
    { type: 'colleague', user: 'bo', answers: true, language: 'en' },
  ]);
  const list = page.getByRole('list', { name: 'When someone sends it' });
  await expect.element(list).toBeVisible();
  expect(list.element().textContent).toMatch(/Email .?Bo.?With the answers, and a link/);

  await add('Add to or remove from a segment');
  await page.getByRole('combobox', { name: 'Segment' }).click();
  await page.getByRole('option', { name: 'Newsletter' }).click();
  await save.click();
  expect(now.actions).toHaveLength(2);

  await page.getByRole('button', { name: /^More for Email/ }).click();
  await page.getByRole('menuitem', { name: 'Remove' }).click();
  expect(now.actions).toMatchObject([{ type: 'segment', way: 'in', segment: 'news' }]);
  await page.getByRole('button', { name: 'Done' }).click();
  await expect.element(page.getByText('1 action after sending')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  expect(now.actions).toHaveLength(2);
});

test('someone chooses the email that the person gets', async () => {
  await open();
  await page.getByRole('button', { name: 'Edit actions' }).click();
  await page.getByRole('button', { name: 'Add an action' }).click();
  await page.getByRole('menuitem', { name: 'Email the person who sent it' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect.element(page.getByText('Fill this in.')).toBeVisible();
  await page.getByRole('button', { name: /^Email Choose/ }).click();
  await page.getByRole('option', { name: 'Thanks' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  expect(now.actions).toMatchObject([{ type: 'person', email: 'thanks' }]);
  const list = page.getByRole('list', { name: 'When someone sends it' });
  expect(list.element().textContent).toMatch(/Send .?Thanks.? to the person/);
});
