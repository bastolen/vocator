import { fn } from 'storybook/test';

import { Count, FilterChip, Row } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Shows one filter that is on, and lets you take it off.
 *
 * - Write the field first and the value after it, so a row of chips reads as a sentence.
 * - Put them between the search field and the table.
 * - `Count` shows how many of something there are, next to a word.
 */
const meta = preview.meta({
  title: 'Labels/FilterChip',
  component: FilterChip,
});

export const Playground = meta.story({
  args: { field: 'City', children: 'Utrecht', onRemove: fn() },
});

export const Examples = meta.story(function Example() {
  return (
    <Row>
      <FilterChip field="City" onRemove={() => {}}>
        Utrecht
      </FilterChip>
      <FilterChip field="Last seen" onRemove={() => {}}>
        this month
      </FilterChip>
      <span>Segments</span>
      <Count>{12}</Count>
      <Count on>{3}</Count>
    </Row>
  );
});
