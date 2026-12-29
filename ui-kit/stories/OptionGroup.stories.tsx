import { useState } from 'react';
import { expect, waitFor } from 'storybook/test';

import {
  BorderField,
  CodeField,
  ColorField,
  More,
  NumberField,
  OptionGroup,
  SidePanel,
  SidesField,
  SizeField,
  type Border,
  type GroupOption,
  type Sides,
  type Size,
} from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';
import { themeColors } from './theme-colors.ts';

/**
 * Options that belong together, such as Color, Typography, Spacing or Border.
 *
 * - Mark the few that most people use with `first`. The others wait in the menu with three dots.
 * - `used` says whether an option has a value of its own. Then it is visible, and the menu can reset it.
 * - An option that someone adds stays until they take it away in the menu, which also resets it.
 * - Give the group a `key` of what you style, such as the id of the block. Then added options do not stay for the next one.
 * - Put what few people need in `More` with the title "Advanced", below the last group.
 *
 * **With the keyboard and a screen reader**
 *
 * - The menu works as every `Menu`. It stays open while you add options, and says which ones are visible.
 * - After a reset, the focus is on the button of the menu, and the reset is read aloud.
 */
const meta = preview.meta({
  title: 'Styling/OptionGroup',
  component: OptionGroup,
});

interface Style {
  color?: string;
  background?: string;
  fontSize?: Size;
  lineHeight?: number;
  letterSpacing?: number;
  padding?: Sides;
  border?: Border;
  css?: string;
}

export const Examples = meta.story(function Example() {
  const [style, setStyle] = useState<Style>({ color: 'main', letterSpacing: 1 });
  const set = (change: Style) => setStyle((before) => ({ ...before, ...change }));
  const option = (key: keyof Style, label: string, first?: boolean) => ({
    key,
    label,
    first,
    used: style[key] !== undefined,
    onReset: () => set({ [key]: undefined }),
  });
  const typography: GroupOption[] = [
    {
      ...option('fontSize', 'Font size', true),
      children: (
        <SizeField
          label="Font size"
          sizes={{ s: 13, m: 16, l: 20, xl: 28 }}
          inherited="m"
          hint={style.fontSize ? undefined : 'From column'}
          value={style.fontSize}
          onChange={(fontSize) => set({ fontSize })}
        />
      ),
    },
    {
      ...option('lineHeight', 'Line height'),
      children: (
        <NumberField
          label="Line height"
          min={1}
          max={3}
          step={0.1}
          value={style.lineHeight ?? ''}
          onChange={({ target }) =>
            set({ lineHeight: target.value ? Number(target.value) : undefined })
          }
        />
      ),
    },
    {
      ...option('letterSpacing', 'Letter spacing'),
      children: (
        <NumberField
          label="Letter spacing"
          unit="px"
          value={style.letterSpacing ?? ''}
          onChange={({ target }) =>
            set({ letterSpacing: target.value ? Number(target.value) : undefined })
          }
        />
      ),
    },
  ];
  return (
    <SidePanel title="Text" width={248}>
      <OptionGroup
        title="Color"
        options={[
          {
            ...option('color', 'Text color', true),
            children: (
              <ColorField
                label="Text color"
                colors={themeColors}
                inherited="text"
                hint={style.color ? undefined : 'From theme'}
                value={style.color}
                onChange={(color) => set({ color })}
              />
            ),
          },
          {
            ...option('background', 'Background', true),
            children: (
              <ColorField
                label="Background"
                colors={themeColors}
                value={style.background}
                onChange={(background) => set({ background })}
              />
            ),
          },
        ]}
      />
      <OptionGroup title="Typography" options={typography} />
      <OptionGroup
        title="Spacing"
        options={[
          {
            ...option('padding', 'Padding'),
            children: (
              <SidesField
                label="Padding"
                value={style.padding}
                onChange={(padding) => set({ padding })}
              />
            ),
          },
        ]}
      />
      <OptionGroup
        title="Border"
        options={[
          {
            ...option('border', 'Border'),
            children: (
              <BorderField
                hideLabel
                label="Border"
                colors={themeColors}
                value={style.border}
                onChange={(border) => set({ border })}
              />
            ),
          },
        ]}
      />
      <More flush title="Advanced">
        <CodeField
          label="Custom CSS"
          value={style.css ?? ''}
          onChange={({ target }) => set({ css: target.value || undefined })}
        />
      </More>
    </SidePanel>
  );
});

export const AddsAndResets = Examples.extend({
  tags: ['!autodocs'],
  play: async ({ canvas, userEvent }) => {
    const menu = canvas.getByRole('button', { name: 'Options for Typography' });
    menu.focus();
    await userEvent.keyboard('{Enter}');
    const height = canvas.getByRole('menuitemcheckbox', { name: 'Line height' });
    await waitFor(() => expect(height).toHaveFocus());
    await userEvent.keyboard('{Enter}');
    await expect(canvas.getByRole('spinbutton', { name: 'Line height' })).toBeVisible();
    await expect(height).toHaveAttribute('aria-checked', 'true');
    // Only a real Escape closes it, so the test presses the button again.
    await userEvent.click(menu);
    // Emptying a field is not the same as taking the option away.
    const spacing = canvas.getByRole('spinbutton', { name: 'Letter spacing' });
    await userEvent.clear(spacing);
    await userEvent.type(spacing, '2');
    await expect(spacing).toHaveValue(2);
    await userEvent.click(menu);
    await userEvent.click(canvas.getByRole('menuitem', { name: 'Reset Letter spacing' }));
    await expect(canvas.queryByRole('spinbutton', { name: 'Letter spacing' })).toBeNull();
    await expect(menu).toHaveFocus();
    await expect(canvas.getByText('Letter spacing reset')).toHaveRole('status');
    await userEvent.click(menu);
    await userEvent.click(canvas.getByRole('menuitem', { name: 'Reset all' }));
    await expect(canvas.queryByRole('spinbutton', { name: 'Line height' })).toBeNull();
    // The menu gets shorter by it, and the focus still goes back to the button.
    const color = canvas.getByRole('button', { name: 'Options for Color' });
    await userEvent.click(color);
    await userEvent.click(canvas.getByRole('menuitem', { name: 'Reset all' }));
    await expect(color).toHaveFocus();
    await expect(canvas.getByRole('button', { name: 'Text color Text' })).toBeVisible();
  },
});
