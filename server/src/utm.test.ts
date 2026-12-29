import { expect, test } from 'vitest';

import { newContent } from './email-content.ts';
import { campaignOf, renameCampaign, startUtm, tagLink } from './utm.ts';

test('a campaign is safe in an address, and is never empty', () => {
  expect(campaignOf('  Café & Straße, 2027! ')).toBe('cafe-strasse-2027');
  expect(campaignOf('ربيع')).toBe('ربيع');
});

test('a template keeps its own source, and the campaign is about the new email', () => {
  expect(startUtm('Autumn', { source: 'shop', campaign: 'spring' })).toEqual({
    ...{ source: 'shop', medium: 'email', campaign: 'autumn' },
  });
});

test('another name only changes a campaign that nobody wrote', () => {
  const content = (campaign?: string) => ({ ...newContent(), utm: { source: 'a', campaign } });
  const renamed = (campaign?: string) =>
    renameCampaign(content(campaign), 'Spring', 'Late spring').utm?.campaign;
  expect(renamed('spring')).toBe('late-spring');
  expect(renamed('mine')).toBe('mine');
  expect(renamed()).toBe(undefined);
});

test('tags come behind what is in the address already, and before the part after the #', () => {
  const utm = { source: 'news', term: ' ' };
  expect(tagLink('https://example.com', utm)).toBe('https://example.com?utm_source=news');
  expect(tagLink('https://example.com/?a=1#b', utm)).toBe(
    'https://example.com/?a=1&utm_source=news#b',
  );
  expect(tagLink('https://example.com/?utm_source=x', utm)).toBe(
    'https://example.com/?utm_source=x',
  );
  expect(tagLink('https://example.com/#b', {})).toBe('https://example.com/#b');
});
