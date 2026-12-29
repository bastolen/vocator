import { expect, test } from 'vitest';

import { openTag, readTags, searchFields, tagAt, tagOf } from '@vocator/ui-kit/merge-tags';

import { sure } from '../sure.ts';
import { fromDoc, toDoc } from './text-doc.ts';

const contact = { group: 'Contact' };
const fields = [
  { ...contact, id: 'contact:first_name', label: 'First name' },
  { ...contact, id: 'contact:email', label: 'Email address' },
  { ...contact, id: 'contact:country', label: 'Country' },
  { ...contact, id: 'contact:country.value', label: 'Country (value)' },
  { group: 'Event', id: 'event:title', label: 'Title' },
  { group: 'Event', id: 'event:email', label: 'Reply to' },
];
const read = (text: string) =>
  readTags(text, fields).map(({ text, field, fallback, isKnown }) => [
    text,
    field,
    fallback,
    isKnown,
  ]);

test('a tag has a source, a name and what to use when it is empty', () => {
  const tags = '{{contact:first_name|there}}, {{ event:title }}{{contact:country.value| a | b }}';
  expect(read(tags)).toEqual([
    ['{{contact:first_name|there}}', 'contact:first_name', 'there', true],
    ['{{ event:title }}', 'event:title', '', true],
    ['{{contact:country.value| a | b }}', 'contact:country.value', 'a | b', true],
  ]);
});

test('without a source, a tag is the only field with that name', () => {
  const fieldOf = (tag: string) => sure(readTags(`{{${tag}}}`, fields)[0]).field;
  expect(['first name', 'firstName', 'COUNTRY', 'country.value', 'title'].map(fieldOf)).toEqual([
    'contact:first_name',
    'contact:first_name',
    'contact:country',
    'contact:country.value',
    'event:title',
  ]);
  expect(fieldOf('Email address')).toBe('contact:email');
  // Two sources have it.
  expect(fieldOf('email')).toBeUndefined();
});

test('a tag that is not a field is found as well', () => {
  expect(read('{{town}} {{contact:first_name|there {{}}')).toEqual([
    ['{{town}}', undefined, '', false],
    ['{{contact:first_name|there', undefined, '', false],
    ['{{}}', undefined, '', false],
  ]);
  expect(sure(read(`{{contact:email|${'a'.repeat(201)}}}`)[0])[1]).toBeUndefined();
});

test('a field of a plugin that is gone stays a field', () => {
  expect(read('{{webshop:last_order|nothing}}')).toEqual([
    ['{{webshop:last_order|nothing}}', 'webshop:last_order', 'nothing', true],
  ]);
});

test('someone finds a field by its label, its name and with the source', () => {
  const find = (words: string) => searchFields(fields, words).map(({ id }) => id);
  expect(find('first')).toEqual(['contact:first_name']);
  // Not every field of a contact, because `contact` starts with these letters too.
  expect(find('co')).toEqual(['contact:country', 'contact:country.value']);
  expect(find('conta')).toHaveLength(4);
  expect(find('contact:co')).toEqual(['contact:country', 'contact:country.value']);
  expect(find('event:')).toEqual(['event:title', 'event:email']);
  expect(find('country.')).toEqual(['contact:country.value']);
});

test('the cursor goes to what to use when it is empty', () => {
  const show = ({ tag, from, to }: ReturnType<typeof openTag>) =>
    `${tag.slice(0, from)}[${tag.slice(from, to)}]${tag.slice(to)}`;
  expect(show(openTag('contact:first_name'))).toBe('{{contact:first_name|[]}}');
  expect(show(openTag('contact:first_name', 'there'))).toBe('{{contact:first_name|[there]}}');
  expect(tagOf('contact:first_name')).toBe('{{contact:first_name}}');
  expect(tagOf('contact:gone', 'a}}b')).toBe('{{contact:gone|ab}}');
  const tags = readTags('a{{title|}}', fields);
  expect([2, 3, 10, 11].map((at) => Boolean(tagAt(tags, at)))).toEqual([false, true, true, false]);
});

test('a tag in the text of an email becomes a field, also when half of it is bold', () => {
  const bold = [{ type: 'bold' }];
  const content = [
    { type: 'text', text: 'Hi {{fir' },
    { type: 'text', text: 'st name|there}}, ', marks: bold },
    { type: 'text', text: '{{town}}{{title' },
    { type: 'hardBreak' },
    { type: 'text', text: '}}' },
  ];
  expect(fromDoc({ type: 'doc', content: [{ type: 'paragraph', content }] }, fields)).toEqual([
    {
      lines: [
        {
          text: [
            { type: 'text', text: 'Hi ' },
            { type: 'field', field: 'contact:first_name', fallback: 'there' },
            { type: 'text', text: ', ', bold: true },
            { type: 'text', text: '{{town}}{{title\n}}' },
          ],
        },
      ],
    },
  ]);
});

test('formatting stays the same in the editor and back', () => {
  const link = 'https://example.com';
  const lines = [
    {
      text: [
        { type: 'text' as const, text: 'One', underline: true as const, strike: true as const },
        { type: 'text' as const, text: 'Two', color: 'main', bold: true as const, link },
        { type: 'text' as const, text: 'Three', color: '#ff0000', italic: true as const },
        { type: 'field' as const, field: 'contact:email', fallback: 'x', color: 'main' },
      ],
    },
  ];
  expect(fromDoc(toDoc('text', { lines }), fields)).toEqual([{ lines }]);
});

test('the questions of forms never change what a short tag means, and are found once', () => {
  const answer = (id: string, label: string, place: string) => ({
    group: 'Answers of a form',
    id,
    label,
    place,
  });
  const all = [
    ...fields,
    answer('entry:first_name', 'First name', 'Brochure'),
    answer('entry:course', 'Course', 'Brochure'),
    answer('entry:course', 'Which course?', 'Open day'),
  ];
  const fieldOf = (tag: string) => sure(readTags(`{{${tag}}}`, all)[0]).field;
  expect(fieldOf('first name')).toBe('contact:first_name');
  expect(fieldOf('course')).toBe('entry:course');
  expect(fieldOf('entry:first_name')).toBe('entry:first_name');
});
