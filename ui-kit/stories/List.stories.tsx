import { EnvelopeSimpleIcon, NotePencilIcon } from '@phosphor-icons/react';

import { Avatar, IconTile, List, ListItem, Status } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Things under each other, each with a title, a line of detail and something on the right.
 *
 * - Use it when people read or open things one by one. To compare them, use a `Table`.
 * - Start each line with an `IconTile` for a thing or an `Avatar` for a person.
 * - `to` opens the item and adds an arrow.
 */
const meta = preview.meta({
  title: 'Layout/List',
  component: List,
});

export const Examples = meta.story(function Example() {
  return (
    <List>
      <ListItem
        to="/emails/1"
        before={<IconTile icon={EnvelopeSimpleIcon} />}
        title="Autumn open evening"
        detail="Email, sent to 1,204 people"
        after="Yesterday"
      />
      <ListItem
        to="/forms/4"
        before={<IconTile icon={NotePencilIcon} />}
        title="Ask for a brochure"
        detail="Form, 38 answers"
        after={<Status tone="wait">Needs a reply address</Status>}
      />
      <ListItem
        before={<Avatar name="Sanne de Wit" size={38} />}
        title="Sanne de Wit"
        detail="Booked Ceramics for beginners"
        after="09:42"
      />
    </List>
  );
});
