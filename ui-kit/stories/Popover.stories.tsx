import { FunnelSimpleIcon } from '@phosphor-icons/react';
import { expect, screen } from 'storybook/test';

import { Button, Checkbox, Explain, Popover, Row, Stack } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * A small panel next to a button, for one or two fields or an explanation.
 *
 * - It closes when you click elsewhere, so never put work in it that someone could lose. Use a `Dialog` for that.
 * - With `toField`, it opens with the first field ready to type in. Use it when that field is what people come for.
 * - `Explain` is a question mark with an explanation behind it. Use it for a word people may not know.
 *
 * **With the keyboard and a screen reader**
 *
 * - Opening it moves to what is inside. Escape closes it and goes back to the button. Leaving it with Tab closes it too.
 */
const meta = preview.meta({
  title: 'Overlays/Popover',
  component: Popover,
});

export const Examples = meta.story({
  render: function Example() {
    return (
      <Row>
        <Popover
          label="Filters"
          trigger={(open) => (
            <Button {...open} kind="second" icon={FunnelSimpleIcon}>
              Filter
            </Button>
          )}
        >
          <Stack gap="small">
            <strong>Show only</strong>
            <Checkbox label="Seen this month" defaultChecked />
            <Checkbox label="Can get email" />
            <Button size="small">Show 318 people</Button>
          </Stack>
        </Popover>
        <Explain label="Bounced">
          The email came back, because the address does not exist or the mailbox is full.
        </Explain>
      </Row>
    );
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Filter' }));
    await expect(await screen.findByText('Show only')).toBeVisible();
  },
});
