import { Avatar, PeoplePill, Person, PersonChip, Row, Stack } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * People are round. Nothing else in Vocator is, so you can tell people apart from things at a glance.
 *
 * - `Avatar` shows someone's first letters. `Person` adds the name and one line of detail.
 * - `PeoplePill` holds a number of people, such as "1,204 people".
 * - `PersonChip` is a person you picked, for example who gets a test email.
 * - Set `off` for someone who can no longer sign in.
 */
const meta = preview.meta({
  title: 'People/Avatar',
  component: Avatar,
});

export const Playground = meta.story({
  args: { name: 'Sanne de Wit', size: 36 },
});

export const Examples = meta.story(function Example() {
  return (
    <Stack>
      <Row gap="large">
        <Person name="Sanne de Wit" detail="sanne@example.com" />
        <Person name="Joris Bakker" detail="Can no longer sign in" off />
      </Row>
      <Row>
        <Avatar name="Mila Jansen" />
        <Avatar name="Noor Visser" size={28} />
        <PeoplePill>1,204 people</PeoplePill>
        <PersonChip name="Sanne de Wit" onRemove={() => {}} />
      </Row>
    </Stack>
  );
});
