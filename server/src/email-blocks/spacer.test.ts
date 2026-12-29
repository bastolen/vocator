import { expect, test } from 'vitest';

import { Content, findProblems } from '../email-content.ts';
import { fill, fillHtml, render, toMjml } from '../email-render.ts';

const line = { id: 'l', type: 'line' };
const email = (...blocks: object[]) =>
  Content.parse({ format: 3, subject: [{ type: 'text', text: 'Hi' }], preview: [], blocks });

test('a spacer has a height from 4 to 200 pixels', () => {
  const accepts = (height?: unknown) =>
    Content.safeParse({
      ...{ format: 3, subject: [], preview: [] },
      blocks: [{ id: 'a', type: 'spacer', height }],
    }).success;
  expect([4, 20, 200].every(accepts)).toBe(true);
  expect([undefined, 3, 201, 10.5, '20', '20px'].some(accepts)).toBe(false);
  expect(findProblems(email({ id: 'a', type: 'spacer', height: 20 }))).toEqual([]);
});

test('a spacer is only space, and a screen reader does not hear it', async () => {
  // An empty paragraph around it has to stay a whole one.
  const empty = { id: 't', type: 'text', lines: [{ text: [] }] };
  const content = email(line, { id: 'a', type: 'spacer', height: 42 }, empty, line);
  for (const one of [content, { ...content, mjml: await toMjml(content) }]) {
    const { html, plain } = await render(one);
    const page = fillHtml(html, {});
    expect(page).toMatch(/<div\s[^>]*height:42px;line-height:42px;"\s*aria-hidden="true">&#8202;</);
    expect(page).not.toMatch(/<(p|div|td)\b[^>]*\/>/);
    if (one === content) {
      expect(fill(plain, {})).toBe('---\n\n---');
    }
  }
});

test('a spacer takes a background and a border', async () => {
  const style = { background: '#abcdef', border: { width: 1, style: 'solid', color: '#123456' } };
  const { html } = await render(email({ id: 'a', type: 'spacer', height: 9, style }));
  expect(fillHtml(html, {})).toContain('background:#abcdef');
});
