import { expect, test } from 'vitest';

import type { RuleGroup } from '../../server/src/rules.ts';
import {
  readFilter,
  readNames,
  readPage,
  readWords,
  writeAddress,
  writeNames,
} from './list-address.ts';

const empty = { search: '', hash: '' };

test('what someone searches for is only in the part that a browser keeps to itself', () => {
  const next = writeAddress(empty, { sort: 'name' }, ' anna+news@example.com & co ');
  expect(next.search).toBe('?sort=name');
  expect(readWords(next.hash)).toBe('anna+news@example.com & co');
  expect(writeAddress({ ...empty, ...next }, { sort: undefined }, ' ')).toEqual(empty);
});

test('an address stays short and readable', () => {
  const { search } = writeAddress(empty, { columns: 'phone,hello:greetings', page: '2' }, '');
  expect(search).toBe('?columns=phone,hello:greetings&page=2');
  const values = new URLSearchParams(search);
  expect(readNames(values, 'columns')).toEqual(['phone', 'hello:greetings']);
  expect(readPage(values)).toBe(2);
});

test('the usual names are not in the address, also after a change back', () => {
  const usual = ['phone', 'tags', 'hello:greetings'];
  expect(writeNames(['tags', 'hello:greetings', 'phone'], usual)).toBeUndefined();
  expect(writeNames(['phone', 'tags'], usual)).toBe('phone,tags');
  expect(writeNames([...usual, 'owner'], usual)).toBe('phone,tags,hello:greetings,owner');
  expect(writeNames(['phone', 'tags', 'owner'], usual)).toBe('phone,tags,owner');
  // Without any column. That is a choice too.
  expect(writeNames([], usual)).toBe('');
  const changed = writeAddress(empty, { columns: writeNames(['tags'], usual) }, '');
  const back = writeAddress(changed, { columns: writeNames(usual, usual) }, '');
  expect(back).toEqual(empty);
});

test('a filter is in the same part, and stays while someone searches', () => {
  const filter: RuleGroup = {
    match: 'all',
    rules: [{ on: 'contact:email', is: 'is', value: 'anna+news@example.com' }],
  };
  const filtered = writeAddress(empty, {}, '', filter);
  expect(filtered.search).toBe('');
  expect(readFilter(filtered.hash)).toEqual(filter);
  const searched = writeAddress(filtered, { page: '2' }, 'anna');
  expect([readWords(searched.hash), readFilter(searched.hash)]).toEqual(['anna', filter]);
  expect(writeAddress(searched, { page: undefined }, '', { match: 'all', rules: [] })).toEqual(
    empty,
  );
  for (const wrong of ['#filter=', '#filter={', '#filter=[]', '#filter={"match":"all"}', '#%']) {
    expect(readFilter(wrong)).toBeUndefined();
  }
});

test('an address that someone changed by hand never breaks the list', () => {
  const values = (text: string) => new URLSearchParams(text);
  for (const page of ['0', '-1', '1.5', 'x', '', '99999999']) {
    expect(readPage(values(`page=${page}`))).toBe(1);
  }
  expect(readNames(values(''), 'columns')).toBeUndefined();
  expect(readNames(values('columns='), 'columns')).toEqual([]);
  expect(readNames(values(`columns=a,,a,${'x'.repeat(300)}`), 'columns')).toEqual(['a']);
  expect(readWords(`#search=${'x'.repeat(300)}`)).toHaveLength(200);
  expect(readWords('#%')).toBe('');
});
