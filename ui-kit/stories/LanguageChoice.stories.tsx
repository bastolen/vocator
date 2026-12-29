import { expect, screen, waitFor } from 'storybook/test';

import { LanguageChoice, LanguageProvider } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Lets someone choose the language of Vocator.
 *
 * - It belongs in Settings, next to `ModeChoice`. Use it once.
 * - Vocator follows the device until someone chooses. The browser remembers the choice.
 * - Every language is written in that language, so people can always find their own. A screen reader also says it in that language.
 * - The flag only helps to find it. It is not read aloud.
 */
const meta = preview.meta({
  title: 'Navigation/LanguageChoice',
  component: LanguageChoice,
});

export const Examples = meta.story(function Example() {
  return (
    <LanguageProvider>
      <LanguageChoice />
    </LanguageProvider>
  );
});

export const RemembersTheChoice = Examples.extend({
  tags: ['!autodocs'],
  play: async ({ canvas, userEvent }) => {
    const field = canvas.getByRole('combobox');
    const pick = async (name: string) => {
      await userEvent.click(field);
      await userEvent.click(await screen.findByRole('option', { name }));
      await waitFor(() => expect(field).toHaveAttribute('aria-expanded', 'false'));
    };
    await pick('Nederlands');
    await expect(field).toHaveAccessibleName('Taal');
    await expect(document.documentElement.lang).toBe('nl');
    await expect(localStorage.getItem('vocator-language')).toBe('nl');
    await pick('Zoals mijn apparaat');
  },
});
