import { TextAUnderlineIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import { expect, fireEvent, waitFor } from 'storybook/test';

import { ColorChoices, ColorField, IconButton, Popover, Stack } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';
import { themeColors } from './theme-colors.ts';

/**
 * Picks a colour for a part of an email: first out of the theme, and any other below it.
 *
 * - It stores the name of a theme colour, such as `main`, so the part follows when the theme changes. A custom colour is stored as `#1d6a5c` and stays the same.
 * - Leave `value` out while nothing is chosen. `inherited` is then the colour that applies, and the `hint` says where it comes from, such as "From column".
 * - Use `warning` for what someone may want to change, such as a low contrast. It does not stop anyone.
 * - `ColorChoices` is what opens from it, for in a `Popover` behind a button of your own, such as in a toolbar.
 * - `onChange` runs for every step while someone drags. Make that one step for undo.
 *
 * **With the keyboard and a screen reader**
 *
 * - The button says the label and the colour. Enter opens the colours, and Escape closes them.
 * - The theme colours are one stop for Tab. The arrow keys choose another one.
 * - In the colour area, left and right change the saturation, and up and down the brightness. With Shift they take steps of ten.
 * - Everyone can type the hex code instead, with or without the #.
 */
const meta = preview.meta({
  title: 'Styling/ColorField',
  component: ColorField,
});

export const Examples = meta.story(function Example() {
  const [text, setText] = useState('main');
  const [link, setLink] = useState('#d9a441');
  const [own, setOwn] = useState<string>();
  const [background, setBackground] = useState<string>();
  return (
    <Stack className="w-[208px]">
      <ColorField label="Text color" colors={themeColors} value={text} onChange={setText} />
      <ColorField
        label="Link color"
        colors={themeColors}
        value={link}
        onChange={setLink}
        warning="Hard to read on this background: 2.2 to 1. Aim for 4.5 to 1."
      />
      <ColorField
        label="Button color"
        colors={themeColors}
        value={own}
        inherited="text"
        hint={own ? undefined : 'From column'}
        onChange={setOwn}
      />
      <ColorField
        label="Background"
        colors={themeColors}
        value={background}
        onChange={setBackground}
      />
    </Stack>
  );
});

export const Open = Examples.extend({
  tags: ['!autodocs'],
  play: async ({ canvas, userEvent }) => {
    canvas.getByRole('button', { name: 'Text color Main' }).focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(canvas.getByRole('dialog', { name: 'Text color' })).toHaveFocus());
    await userEvent.tab();
    await expect(canvas.getByRole('radio', { name: 'Main' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    await expect(canvas.getByRole('button', { name: 'Text color Text on main' })).toBeVisible();
    await userEvent.tab();
    const area = canvas.getByRole('slider', { name: 'Saturation and brightness' });
    await expect(area).toHaveFocus();
    // White has no hue, so only the brightness changes here.
    await userEvent.keyboard('{Shift>}{ArrowDown}{/Shift}');
    await expect(canvas.getByRole('button', { name: 'Text color #e6e6e6 Custom' })).toBeVisible();
    await expect(area).toHaveAttribute('aria-valuetext', 'Saturation 0%, brightness 90%');
    // A grey keeps the hue that someone picks.
    const hue = canvas.getByRole('slider', { name: 'Hue' });
    await fireEvent.change(hue, { target: { value: '120' } });
    area.focus();
    await userEvent.keyboard('{Shift>}{ArrowRight}{/Shift}');
    await expect(canvas.getByRole('button', { name: 'Text color #cfe6cf Custom' })).toBeVisible();
    const code = canvas.getByRole('textbox', { name: 'Hex code' });
    await userEvent.clear(code);
    await userEvent.type(code, 'zz{Enter}');
    await expect(canvas.getByText(/Use six digits/)).toBeVisible();
    await userEvent.clear(code);
    await userEvent.type(code, '1D6{Enter}');
    await expect(canvas.getByRole('button', { name: 'Text color #11dd66 Custom' })).toBeVisible();
  },
});

/** The same choices behind a button in a toolbar. */
export const InToolbar = meta.story({
  render: function Example() {
    const [color, setColor] = useState<string>();
    return (
      <Popover
        label="Text color"
        trigger={(open) => (
          <IconButton {...open} icon={TextAUnderlineIcon} label="Text color" outlined />
        )}
      >
        <ColorChoices
          colors={themeColors}
          value={color}
          color={themeColors.find(({ key }) => key === color)?.value ?? color}
          onChange={setColor}
          warning={color === 'main' ? 'Hard to read on this background.' : false}
        />
      </Popover>
    );
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Text color' }));
    await userEvent.click(await canvas.findByRole('radio', { name: 'Main' }));
    await expect(canvas.getByRole('radio', { name: 'Main' })).toBeChecked();
    await expect(canvas.getByText('Hard to read on this background.')).toBeVisible();
  },
});
