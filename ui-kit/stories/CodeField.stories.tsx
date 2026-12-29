import { useState } from 'react';
import { expect } from 'storybook/test';

import { CodeField, Stack } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * A few lines of code, such as custom CSS for a block.
 *
 * - Set `line` when you know where the mistake is. The error then starts with it, and a button goes to that line.
 * - To show code that people copy, use `Code`.
 *
 * **With the keyboard and a screen reader**
 *
 * - Tab goes to the next field and does not type a tab, so nobody gets stuck.
 * - A mistake is read aloud when it shows up. The button selects the line.
 * - Code reads from left to right in every language.
 */
const meta = preview.meta({
  title: 'Fields/CodeField',
  component: CodeField,
});

export const Examples = meta.story(function Example() {
  const [good, setGood] = useState('& a {\n  color: #1d6a5c;\n}');
  const [wrong, setWrong] = useState('& {\n  padding: 8px;\n  colr: red;\n}');
  return (
    <Stack className="w-[208px]">
      <CodeField
        label="Custom CSS"
        hint="& is the block itself."
        maxLength={10_000}
        rows={5}
        value={good}
        onChange={(event) => setGood(event.target.value)}
      />
      <CodeField
        label="CSS of the column"
        rows={5}
        value={wrong}
        onChange={(event) => setWrong(event.target.value)}
        line={3}
        error="“colr” does not exist. Did you mean “color”?"
      />
    </Stack>
  );
});

export const GoesToTheLine = Examples.extend({
  tags: ['!autodocs'],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Go to line 3' }));
    const field = canvas.getByRole<HTMLTextAreaElement>('textbox', { name: 'CSS of the column' });
    await expect(field).toHaveFocus();
    await expect(field.value.slice(field.selectionStart, field.selectionEnd)).toBe('  colr: red;');
  },
});
