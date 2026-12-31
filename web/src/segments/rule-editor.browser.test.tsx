import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page, server, userEvent } from 'vitest/browser';

import { LanguageProvider } from '@vocator/ui-kit';

import type { Kind, Rule, RuleGroup, Subject } from '../../../server/src/rules.ts';
import '../style.css';
import { sure } from '../sure.ts';
import { RuleEditor } from './rule-editor.tsx';

const subject = (on: string, kind: Kind, title = ''): Subject => ({
  ...{ on, kind, title, titles: {}, options: [], sensitive: false },
});
/** What a rule about emails can choose. */
const emails: Subject = {
  ...subject('email:received', 'event'),
  details: [
    {
      ...{ key: 'email', title: '', titles: {} },
      options: [
        { value: 'marketing', label: 'Any marketing email', whole: true },
        { value: 'service', label: 'Any service email', whole: true },
        { value: 'autumn', label: 'Autumn newsletter' },
        { value: 'open-day', label: 'Open day' },
      ],
    },
  ],
};
const about = {
  subjects: [
    emails,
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

function Screen({ tried, subjects }: { tried: boolean; subjects?: Subject[] }) {
  const [value, setValue] = useState(rules);
  rules = value;
  const known = subjects ? { ...about, subjects } : about;
  return <RuleEditor about={known} tried={tried} value={value} onChange={setValue} />;
}

function open(start: RuleGroup, tried = false, subjects?: Subject[]) {
  rules = start;
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <LanguageProvider>
      <MemoryRouter>
        <Screen {...{ tried, subjects }} />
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

// Safari only goes to a button with Option.
const tab = server.browser === 'webkit' ? '{Alt>}{Tab}{/Alt}' : '{Tab}';

test('makes a rule with only the keyboard', async () => {
  open({ match: 'all', rules: [] });
  await page.getByRole('button', { name: 'Add a rule' }).click();
  await expect.element(page.getByRole('button', { name: /What the rule is about/ })).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  await expect.element(page.getByRole('option', { name: 'City' })).toBeVisible();
  await userEvent.keyboard('city{Enter}');
  await userEvent.keyboard(`${tab}${tab}`);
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

const received: Rule = { on: 'email:received', is: 'at-least', value: 1 };
const select = async (label: string, option: string) => {
  await page.getByRole('combobox', { name: label, exact: true }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
};

test('a rule about emails starts with any email, at least one, at any time', async () => {
  open({ match: 'all', rules: [] });
  await page.getByRole('button', { name: 'Add a rule' }).click();
  await expect.element(page.getByRole('button', { name: /What the rule is about/ })).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  await expect.element(page.getByRole('option', { name: 'Received an email' })).toBeVisible();
  await userEvent.keyboard('received{Enter}');
  expect(rules.rules).toEqual([received]);
});

test('chooses which emails, how many and when', async () => {
  open({ match: 'all', rules: [{ ...received, not: true }] });
  await select('Which ones: Emails', 'any service email');
  const service = { where: { email: { is: 'any', value: ['service'] } } };
  expect(rules.rules).toEqual([{ ...received, ...service, not: true }]);

  await select('Which ones: Emails', 'one of');
  await page.getByRole('button', { name: /^Emails/ }).click();
  await page.getByRole('checkbox', { name: 'Open day' }).click();
  await userEvent.keyboard('{Escape}');
  const chosen = { where: { email: { is: 'any', value: ['open-day'] } } };
  expect(rules.rules).toEqual([{ ...received, ...chosen, not: true }]);

  await select('When', 'in the last');
  await page.getByRole('spinbutton', { name: 'Number of days' }).fill('90');
  await select('How many', 'never');
  const when = { when: { is: 'last', value: 90 } };
  const { value: _, ...never } = { ...received, ...chosen, ...when, is: 'never', not: true };
  expect(rules.rules).toEqual([never]);
  await expect
    .element(page.getByRole('spinbutton', { name: 'Number', exact: true }))
    .not.toBeInTheDocument();

  await select('When', 'at any time');
  await select('Which ones: Emails', 'any email');
  await select('How many', 'at least');
  expect(rules.rules).toEqual([{ ...received, not: true }]);
});

test('says which part of a rule about emails is not finished', async () => {
  const rule: Rule = {
    ...{ on: 'email:received', is: 'at-least' },
    ...{ where: { email: { is: 'any', value: [] } }, when: { is: 'last' } },
  };
  open({ match: 'all', rules: [rule] }, true);
  await expect.element(page.getByText('Fill this in, or remove the rule.').first()).toBeVisible();
  expect(page.getByText('Fill this in, or remove the rule.').elements()).toHaveLength(3);
});

const visited: Rule = { on: 'visit:page', is: 'at-least', value: 1 };
const visits = [
  {
    ...subject('visit:page', 'event'),
    details: [{ key: 'page', title: '', titles: {}, options: [], free: true as const }],
  },
  {
    ...subject('visit:utm', 'event'),
    details: ['utm_source', 'utm_campaign'].map((key) => ({
      ...{ key, title: '', titles: {}, options: [], free: true as const },
    })),
  },
  {
    ...subject('visit:device', 'event'),
    details: [
      { key: 'device', title: '', titles: {}, options: [{ value: 'phone', label: 'Phone' }] },
    ],
  },
];

test('writes which page someone visited: a whole address, or how it starts', async () => {
  open({ match: 'all', rules: [visited] }, false, visits);
  await select('Which ones: Page', 'page is');
  await page.getByRole('textbox', { name: 'Page' }).fill('/pricing');
  expect(rules.rules).toEqual([
    { ...visited, where: { page: { is: 'any', value: ['/pricing'] } } },
  ]);
  await expect.element(page.getByText(/^Such as \/pricing on every website/)).toBeVisible();
  // What someone typed stays.
  await select('Which ones: Page', 'page starts with');
  expect(rules.rules).toEqual([
    { ...visited, where: { page: { is: 'starts', value: '/pricing' } } },
  ]);
  await select('How many', 'never');
  await expect.element(page.getByText(/^People who never visited/)).toBeVisible();
  await select('Which ones: Page', 'any page');
  expect(rules.rules).toEqual([{ on: 'visit:page', is: 'never' }]);
});

test('shows only the UTM values that someone chose', async () => {
  open({ match: 'all', rules: [{ ...visited, on: 'visit:utm' }] }, false, visits);
  await select('Add a UTM value', 'utm_source');
  await page.getByRole('textbox', { name: 'utm_source' }).fill('newsletter');
  await select('Add a UTM value', 'utm_campaign');
  await select('Which ones: utm_campaign', 'utm_campaign contains');
  await page.getByRole('textbox', { name: 'utm_campaign' }).fill('spring');
  const source = { is: 'any', value: ['newsletter'] };
  const where = { utm_source: source, utm_campaign: { is: 'contains', value: 'spring' } };
  expect(rules.rules).toEqual([{ ...visited, on: 'visit:utm', where }]);
  // Then there is nothing more to add. After one goes, there is again, and it gets the focus.
  await select('Which ones: utm_campaign', 'any utm_campaign');
  expect(rules.rules).toEqual([{ ...visited, on: 'visit:utm', where: { utm_source: source } }]);
  await expect.element(page.getByRole('combobox', { name: 'Add a UTM value' })).toHaveFocus();
});

test('a page that is not filled in is not finished', async () => {
  const where = { page: { is: 'any' as const, value: [] } };
  open({ match: 'all', rules: [{ ...visited, where }] }, true, visits);
  await expect.element(page.getByText('Fill this in, or remove the rule.')).toBeVisible();
});

test('who may not see emails sees that there is a rule, and cannot make one', async () => {
  const closed = { ...emails, closed: true as const, details: [] };
  const chosen = { where: { email: { is: 'any' as const, value: ['autumn'] } } };
  open({ match: 'all', rules: [{ ...received, ...chosen }] }, true, [
    closed,
    ...about.subjects.slice(1),
  ]);
  await expect.element(page.getByText(/Your role does not let you see emails/)).toBeVisible();
  expect(document.body.textContent).not.toContain('Autumn');
  expect(page.getByRole('combobox').elements()).toHaveLength(0);
  await page.getByRole('button', { name: 'Add a rule' }).click();
  await expect.element(page.getByRole('button', { name: /What the rule is about/ })).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  await expect.element(page.getByRole('option', { name: 'City' })).toBeVisible();
  expect(page.getByRole('option', { name: 'Received an email' }).elements()).toHaveLength(0);
});

/** The two rules of a score, as the server gives them. */
const scores: Subject[] = [
  { ...subject('score:donor', 'number', 'Donor'), always: true },
  {
    ...{ ...subject('level:donor', 'choice', 'Donor'), always: true },
    options: [
      { value: 'low-id', label: 'Low' },
      { value: 'high-id', label: 'High' },
    ],
  },
];

test('a score has a rule about the points and one about the level', async () => {
  open({ match: 'all', rules: [] }, false, scores);
  await page.getByRole('button', { name: 'Add a rule' }).click();
  await userEvent.keyboard('{Enter}');
  await expect.element(page.getByRole('option', { name: 'Donor (points)' })).toBeVisible();
  await userEvent.keyboard('donor (level){Enter}');
  await expect.poll(() => rules.rules).toMatchObject([{ on: 'level:donor', is: 'any' }]);
  await userEvent.keyboard(`${tab}${tab}{Enter}`);
  await page.getByRole('checkbox', { name: 'High' }).click();
  await expect.poll(() => rules.rules).toMatchObject([{ is: 'any', value: ['high-id'] }]);
});

test('who may not see scores sees that there is a rule, and cannot make one', async () => {
  const closed = scores.map((one) => ({ ...one, title: '', options: [], closed: true as const }));
  open({ match: 'all', rules: [{ on: 'level:donor', is: 'any', value: ['high-id'] }] }, false, [
    ...closed,
    ...about.subjects,
  ]);
  await expect.element(page.getByText(/Your role does not let you see scores/)).toBeVisible();
  await expect.element(page.getByText('Donor')).not.toBeInTheDocument();
  await page.getByRole('button', { name: 'Add a rule' }).click();
  await userEvent.keyboard('{Enter}');
  await expect.element(page.getByRole('option', { name: 'City' })).toBeVisible();
  expect(page.getByRole('option', { name: /Donor|score/i }).elements()).toHaveLength(0);
});

test('says for which emails Vocator does not find out who opened them', async () => {
  const detail = sure(emails.details?.[0]);
  const options = detail.options.map((option) =>
    option.value === 'autumn' ? { ...option, unknown: true as const } : option,
  );
  const of = (on: string): Subject => ({ ...emails, on, details: [{ ...detail, options }] });
  const where = (...value: string[]) => ({ where: { email: { is: 'any' as const, value } } });
  const rule = { ...received, on: 'email:opened' };
  const subjects = [of('email:opened'), of('email:clicked')];

  open({ match: 'all', rules: [{ ...rule, ...where('autumn', 'open-day') }] }, false, subjects);
  await expect.element(page.getByText(/does not see who opens these emails/)).toBeVisible();
  const link = page.getByRole('link', { name: 'Autumn newsletter' });
  await expect.element(link).toHaveAttribute('href', '/emails/autumn');
  expect(page.getByRole('link', { name: 'Open day' }).elements()).toHaveLength(0);
  await select('How many', 'never');
  await expect.element(page.getByText(/People who did not receive an email/)).toBeVisible();
  stop();

  open({ match: 'all', rules: [rule, { ...received, on: 'email:clicked' }] }, false, subjects);
  await expect.element(page.getByText(/Only emails that count opens per person/)).toBeVisible();
  await expect.element(page.getByText(/Emails that do not follow clicks/)).toBeVisible();
});

test('chooses a link from the emails, or a part of its address', async () => {
  const asked: string[] = [];
  vi.spyOn(window, 'fetch').mockImplementation(async (url) => {
    asked.push(String(url));
    return Response.json(['https://example.com/courses', 'https://example.com/open-day']);
  });
  const link = { ...{ key: 'link', title: '', titles: {} }, options: [], free: true as const };
  const subject = { ...emails, on: 'email:clicked', details: [...(emails.details ?? []), link] };
  const rule: Rule = { ...received, on: 'email:clicked' };
  open({ match: 'all', rules: [rule] }, true, [subject]);

  await select('Which ones: Link', 'link contains');
  await expect.element(page.getByText('Fill this in, or remove the rule.')).toBeVisible();
  await page.getByRole('textbox', { name: 'link contains' }).fill('/courses');
  const contains = { is: 'contains' as const, value: '/courses' };
  expect(rules.rules).toEqual([{ ...rule, where: { link: contains } }]);

  // Without chosen emails, there is no list of links.
  await page.getByRole('combobox', { name: 'Which ones: Link' }).click();
  await expect.element(page.getByRole('option', { name: 'any link' })).toBeVisible();
  expect(page.getByRole('option', { name: 'link is one of' }).elements()).toHaveLength(0);
  await page.getByRole('option', { name: 'any link' }).click();
  expect(rules.rules).toEqual([rule]);

  await select('Which ones: Emails', 'one of');
  await page.getByRole('button', { name: /^Emails/ }).click();
  await page.getByRole('checkbox', { name: 'Open day' }).click();
  await userEvent.keyboard('{Escape}');
  await select('Which ones: Link', 'link is one of');
  await page.getByRole('button', { name: /^Link/ }).click();
  await page.getByRole('checkbox', { name: 'https://example.com/courses' }).click();
  expect(asked.at(-1)).toContain('/emails/links?emails=open-day');
  const email = { is: 'any' as const, value: ['open-day'] };
  const chosen = { is: 'any' as const, value: ['https://example.com/courses'] };
  expect(rules.rules).toEqual([{ ...rule, where: { email, link: chosen } }]);
});

test('a rule of a plugin can count what people do', async () => {
  // The key can be the same as one of Vocator.
  const product = { ...{ key: 'email', title: 'Product', titles: {} } };
  const options = [{ value: 'set', label: 'Ceramics set' }];
  const bought: Subject = {
    ...{ ...emails, on: 'shop:bought', title: 'Bought a product' },
    ...{ details: [{ ...product, options }], permission: 'shop.orders' },
  };
  const rule: Rule = { on: 'shop:bought', is: 'at-least', value: 2 };
  open({ match: 'all', rules: [rule] }, false, [bought]);
  await expect.element(page.getByText('times', { exact: true })).toBeVisible();
  await select('Which ones: Product', 'Product: one of');
  await page.getByRole('button', { name: /^Product/ }).click();
  await page.getByRole('checkbox', { name: 'Ceramics set' }).click();
  expect(rules.rules).toEqual([{ ...rule, where: { email: { is: 'any', value: ['set'] } } }]);

  open({ match: 'all', rules: [rule] }, false, [{ ...bought, closed: true }]);
  await expect
    .element(page.getByText('Your role does not let you see what this rule is about.'))
    .toBeVisible();
});
