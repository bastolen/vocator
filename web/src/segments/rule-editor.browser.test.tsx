import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { LanguageProvider } from '@vocator/ui-kit';

import type { Kind, Rule, RuleGroup, Subject } from '../../../server/src/rules.ts';
import '../style.css';
import { RuleEditor } from './rule-editor.tsx';

const subject = (on: string, kind: Kind, title = ''): Subject => ({
  ...{ on, kind, title, titles: {}, options: [], sensitive: false },
});
const about = {
  subjects: [
    ...[subject('tags', 'tags'), subject('contact:city', 'text', 'City')],
    subject('contact:balance', 'number', 'Balance'),
  ],
  tags: [{ id: 'student', name: 'Student' }],
  ...{ owners: [], segments: [] },
};
const city = (value: string): Rule => ({ on: 'contact:city', is: 'is', value });
const [one, two, three] = [city('One'), city('Two'), city('Three')];

let rules: RuleGroup;
let stop = () => {};
afterEach(() => stop());

function Screen({ tried }: { tried: boolean }) {
  const [value, setValue] = useState(rules);
  rules = value;
  return <RuleEditor about={about} tried={tried} value={value} onChange={setValue} />;
}

function open(start: RuleGroup, tried = false) {
  rules = start;
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <LanguageProvider>
      <MemoryRouter>
        <Screen tried={tried} />
      </MemoryRouter>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
  };
}

/** Presses the word before a rule, and chooses another one. */
async function join(index: number, word: string) {
  await page
    .getByRole('button', { name: /change how these rules/ })
    .nth(index)
    .click();
  await page.getByRole('menuitem', { name: word, exact: true }).click();
}

test('"or" is for the whole group, and "and not" only for what comes after it', async () => {
  open({ match: 'all', rules: [one, two, three] });
  await join(0, 'and not');
  expect(rules).toEqual({ match: 'all', rules: [one, { ...two, not: true }, three] });
  await join(1, 'or');
  expect(rules).toEqual({ match: 'any', rules: [one, two, three] });
  await join(0, 'and');
  expect(rules).toEqual({ match: 'all', rules: [one, two, three] });
});

test('a rule keeps its "not" when the one before it goes away', async () => {
  open({ match: 'all', rules: [one, { ...two, not: true }] });
  await page
    .getByRole('button', { name: /^Remove/ })
    .first()
    .click();
  expect(rules.rules).toEqual([{ ...two, not: true }]);
  await expect.element(page.getByText('not', { exact: true })).toBeVisible();
});

test('makes a rule with only the keyboard', async () => {
  open({ match: 'all', rules: [] });
  await page.getByRole('button', { name: 'Add a rule' }).click();
  await expect.element(page.getByRole('button', { name: /What the rule is about/ })).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  await expect.element(page.getByRole('option', { name: 'City' })).toBeVisible();
  await userEvent.keyboard('city{Enter}');
  await userEvent.tab();
  await userEvent.tab();
  await userEvent.keyboard('Utrecht');
  expect(rules.rules).toEqual([city('Utrecht')]);
});

test('a number stays as someone types it', async () => {
  const balance = (is: Rule['is'], value?: Rule['value']): Rule => ({
    ...{ on: 'contact:balance', is, value },
  });
  open({ match: 'all', rules: [balance('is'), balance('between')] });
  const fields = page.getByRole('spinbutton');
  for (const [index, number] of ['-0.05', '100.05', '1000.001'].entries()) {
    await fields.nth(index).click();
    await userEvent.keyboard(number);
    await expect.element(fields.nth(index)).toHaveValue(Number(number));
  }
  expect(rules.rules).toEqual([balance('is', -0.05), balance('between', [100.05, 1000.001])]);
});

test('an empty group goes away with its last rule', async () => {
  open({ match: 'all', rules: [one, { match: 'any', rules: [two] }] });
  await page
    .getByRole('button', { name: /^Remove/ })
    .nth(1)
    .click();
  expect(rules.rules).toEqual([one]);
});

test('a group stops at five levels deep', async () => {
  const nest = (level: number): RuleGroup => ({
    match: 'all',
    rules: level ? [nest(level - 1)] : [one],
  });
  open(nest(5));
  await expect
    .element(page.getByRole('button', { name: 'Rule', exact: true }).first())
    .toBeVisible();
  expect(page.getByRole('button', { name: 'Rule', exact: true }).elements()).toHaveLength(5);
  expect(page.getByRole('button', { name: 'Group', exact: true }).elements()).toHaveLength(4);
});

test('says what is not finished, and shows a rule that nothing knows', async () => {
  open(
    {
      match: 'all',
      rules: [
        { on: 'tags', is: 'any' },
        { on: 'shop:orders', is: 'empty' },
      ],
    },
    true,
  );
  await expect.element(page.getByText('Fill this in, or remove the rule.')).toBeVisible();
  await expect.element(page.getByText('Something that is not there now')).toBeVisible();
  expect(document.querySelectorAll('[data-rule-wrong]')).toHaveLength(2);
});
