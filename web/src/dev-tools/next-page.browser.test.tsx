import { afterEach, expect, test } from 'vitest';

import { pageAfterSignIn } from './next-page.ts';

const before = location.href;
afterEach(() => history.replaceState(null, '', before));

const from = (address: string) => {
  history.replaceState(null, '', address);
  return pageAfterSignIn();
};

test('the developer tools go on to the page someone wanted to see', () => {
  const wanted = encodeURIComponent('/auth/pages/one?tab=style');
  expect(from(`/auth/login?to=${wanted}#menu`)).toBe('/auth/pages/one?tab=style#menu');
  expect(from('/auth/login')).toBe('/auth');
  expect(from('/setup')).toBe('/auth');
  // Anyone can make a link to the login.
  for (const to of [
    'https://evil.example.com/auth/pages',
    '//evil.example.com/auth',
    '/auth/login',
  ]) {
    expect(from(`/auth/login?to=${encodeURIComponent(to)}`)).toBe('/auth');
  }
});

test('the developer tools load any other page again', () => {
  expect(from('/auth/pages/one')).toBeUndefined();
});
