import { useState } from 'react';
import { expect } from 'storybook/test';

import { Stack, TagField } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';
import { sure } from '../src/components/sure.ts';

/**
 * Takes several short values: tags, addresses or people.
 *
 * - Enter or a comma adds what you typed. Backspace takes away the last one.
 * - With `suggestions`, a list shows what fits while someone types. They can still add a new word.
 * - Set `people` when the values are people. They turn round.
 *
 * **With the keyboard and a screen reader**
 *
 * - Enter or a comma adds a word. Backspace in an empty field removes the last one.
 * - The arrow keys go through the suggestions, Enter adds the marked one, and Escape closes the list.
 * - What was added or removed is read aloud.
 */
const meta = preview.meta({
  title: 'Fields/TagField',
  component: TagField,
});

export const Examples = meta.story(function Example() {
  const [tags, setTags] = useState(['Ceramics', 'Evening course']);
  const [people, setPeople] = useState(['Sanne de Wit', 'Joris Bakker']);
  return (
    <Stack>
      <TagField label="Tags" values={tags} onChange={setTags} hint="Press Enter after each one." />
      <TagField label="Send the test to" values={people} onChange={setPeople} people />
    </Stack>
  );
});

export const SaysWhatChanged = Examples.extend({
  tags: ['!autodocs'],
  play: async ({ canvas, userEvent }) => {
    const field = sure(canvas.getAllByRole('textbox')[0]);
    await userEvent.type(field, 'winter{Enter}');
    await expect(canvas.getAllByRole('status')[0]).toHaveTextContent('winter added');
    await userEvent.click(canvas.getByRole('button', { name: 'Remove winter' }));
    await expect(canvas.getAllByRole('status')[0]).toHaveTextContent('winter removed');
    await expect(field).toHaveFocus();
  },
});

export const Suggestions = meta.story(function Example() {
  const [tags, setTags] = useState(['Student']);
  return (
    <TagField
      label="Tags"
      values={tags}
      onChange={setTags}
      suggestions={['Ceramics', 'Life drawing', 'Screen printing', 'Student']}
    />
  );
});

export const ChoosesASuggestion = Suggestions.extend({
  tags: ['!autodocs'],
  play: async ({ canvas, userEvent }) => {
    const field = canvas.getByRole('combobox');
    await userEvent.type(field, 'in');
    await expect(canvas.getAllByRole('option')).toHaveLength(2);
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    await expect(field).toHaveAttribute(
      'aria-activedescendant',
      sure(canvas.getAllByRole('option')[1]).id,
    );
    await userEvent.keyboard('{Enter}');
    await expect(canvas.getByText('Screen printing')).toBeVisible();
    await expect(field).toHaveFocus();
    // Without choosing one, Enter adds what someone typed, as it was written before.
    await userEvent.type(field, 'ceramics{Enter}');
    await expect(canvas.getByText('Ceramics')).toBeVisible();
    await userEvent.type(field, 'life{Escape}');
    await expect(field).toHaveAttribute('aria-expanded', 'false');
    await userEvent.type(field, '{ArrowDown}');
    await userEvent.click(canvas.getByRole('option', { name: 'Life drawing' }));
    await expect(field).toHaveFocus();
    await userEvent.type(field, 'in');
  },
});
