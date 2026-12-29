import { Card, Columns, Status } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Holds one thing you can open or move, such as an email or a plugin.
 *
 * - Do not put every group on a screen in a card. A `Section` with space around it is calmer.
 * - `to` makes the whole card a link. Then leave out other buttons inside it.
 * - `quiet` gives it a mist background instead of a line, for something that only informs.
 * - Never put a card in a card.
 */
const meta = preview.meta({
  title: 'Layout/Card',
  component: Card,
});

export const Playground = meta.story({
  args: { children: 'Everything that belongs together.' },
});

export const Examples = meta.story(function Example() {
  return (
    <Columns>
      <Card to="/emails/1">
        <strong>Autumn open evening</strong>
        <p>Goes to 1,204 people</p>
        <Status tone="draft">Draft</Status>
      </Card>
      <Card quiet>
        <strong>Tip</strong>
        <p>People open more emails on Tuesday morning.</p>
      </Card>
    </Columns>
  );
});
