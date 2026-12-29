import { Details, Status, Tag, TextLink } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * What we know about one person or thing: a name and a value on each line.
 *
 * - Leave out what is empty, or say how to add it.
 * - Values can be a `Status`, a `Tag` or a `TextLink`.
 */
const meta = preview.meta({
  title: 'Data/Details',
  component: Details,
});

export const Examples = meta.story(function Example() {
  return (
    <Details
      items={[
        { name: 'Email', value: 'sanne@example.com' },
        { name: 'City', value: 'Utrecht' },
        { name: 'Added by', value: <TextLink to="/forms/4">Ask for a brochure</TextLink> },
        { name: 'Tags', value: <Tag>Ceramics</Tag> },
        { name: 'Can get email', value: <Status tone="good">Yes, since March</Status> },
      ]}
    />
  );
});
