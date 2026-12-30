import { createRoot } from 'react-dom/client';
import { afterEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';

import { CodeField, Field, LanguageProvider, SearchField, TagField } from '@vocator/ui-kit';

import layout from '../../server/src/form-layout.css?inline';
import './style.css';

let stop = () => {};
afterEach(() => stop());

const sizes = () =>
  [...document.querySelectorAll('input, textarea, select')].map(
    (field) => getComputedStyle(field).fontSize,
  );

test('the text in a field is never smaller than 16 pixels, also on a large screen', async () => {
  await page.viewport(1280, 900);
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <LanguageProvider>
      <Field label="Name" />
      <Field label="Password" height={44} />
      <SearchField label="Search" />
      <TagField label="Tags" values={[]} onChange={() => {}} />
      <CodeField label="Code" />
      <input aria-label="From a plugin" />
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
  };
  await expect.element(page.getByLabelText('From a plugin')).toBeVisible();
  expect(sizes()).toEqual(Array.from({ length: 6 }, () => '16px'));
});

test('a form has fields of 16 pixels, until a website or a theme makes them smaller', () => {
  const style = document.head.appendChild(document.createElement('style'));
  const place = document.body.appendChild(document.createElement('div'));
  place.className = 'vocator-form';
  place.innerHTML = '<input class="vf-field"><select class="vf-field"></select>';
  stop = () => {
    style.remove();
    place.remove();
  };
  style.textContent = layout;
  expect(sizes()).toEqual(['16px', '16px']);
  style.textContent = `${layout} .vf-field { font-size: 14px }`;
  expect(sizes()).toEqual(['14px', '14px']);
});
