import { Row, Stack, Status } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Says how something is doing, always with an icon and a word.
 *
 * - `good` for done or fine, `wait` for needs a look, `bad` for failed, `quiet` for over or off.
 * - `live` is for a campaign that is running now. `draft` is for one that has not started.
 * - Use one or two words, such as "Delivered" or "No reply address".
 * - Use `filled` for one status next to a title. In a table, leave it out, so a column stays calm.
 * - Never show a status with colour alone.
 */
const meta = preview.meta({
  title: 'Labels/Status',
  component: Status,
});

export const Playground = meta.story({
  args: { tone: 'good', children: 'Delivered' },
});

export const Examples = meta.story(function Example() {
  return (
    <Stack>
      <Row gap="normal">
        <Status tone="live">Live</Status>
        <Status tone="draft">Draft</Status>
        <Status tone="good">Delivered</Status>
        <Status tone="wait">Waiting</Status>
        <Status tone="bad">Bounced</Status>
        <Status tone="quiet">Ended</Status>
      </Row>
      <Row>
        <Status filled tone="live">
          Live
        </Status>
        <Status filled tone="draft">
          Draft
        </Status>
        <Status filled tone="good">
          Delivered
        </Status>
        <Status filled tone="wait">
          Waiting
        </Status>
        <Status filled tone="bad">
          Bounced
        </Status>
        <Status filled tone="quiet">
          Ended
        </Status>
      </Row>
    </Stack>
  );
});
