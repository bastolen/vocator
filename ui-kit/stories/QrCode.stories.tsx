import { expect } from 'storybook/test';

import { Code, QrCode, Row, Stack } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * A square that a phone reads with its camera, such as for an authenticator app.
 *
 * - Always show the same thing as text too, with `Code`. Someone may be on their phone already, or cannot
 *   use a camera.
 * - It stays black on white in the dark, because many apps cannot read it the other way round.
 *
 * **With the keyboard and a screen reader**
 *
 * - It is read as a picture with its `label`.
 */
const meta = preview.meta({
  title: 'Data/QrCode',
  component: QrCode,
});

export const Playground = meta.story({
  args: {
    value: 'https://vocator.example.com/open-evening',
    label: 'QR code for the open evening',
  },
});

export const WithTheText = meta.story(function Example() {
  return (
    <Row>
      <QrCode
        value="https://vocator.example.com/open-evening"
        label="QR code for the open evening"
      />
      <Stack>
        <p>Or type this address:</p>
        <Code>https://vocator.example.com/open-evening</Code>
      </Stack>
    </Row>
  );
});

export const IsAPictureWithAName = Playground.extend({
  tags: ['!autodocs'],
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('img', { name: 'QR code for the open evening' })).toBeVisible();
  },
});
