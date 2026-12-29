import { GearSixIcon, PathIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { Button, FindAnything, Key } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Finds a person, a campaign or a screen from anywhere, with ⌘K.
 *
 * - Vocator shows it. A plugin can add its own things to the results.
 * - Group results by kind, with people first.
 * - `Key` shows a key on the keyboard.
 *
 * **With the keyboard and a screen reader**
 *
 * - The arrow keys move through what was found, Enter opens it and Escape closes the search.
 * - How much was found is read aloud.
 */
const meta = preview.meta({
  title: 'Overlays/FindAnything',
  component: FindAnything,
});

export const Examples = meta.story(function Example() {
  const [open, setOpen] = useState(true);
  const [query, setQuery] = useState('san');
  return (
    <>
      <Button kind="second" onClick={() => setOpen(true)}>
        Find anything <Key>⌘K</Key>
      </Button>
      <FindAnything
        open={open}
        onClose={() => setOpen(false)}
        query={query}
        onQuery={setQuery}
        groups={[
          {
            title: 'People',
            items: [
              {
                id: '1',
                title: 'Sanne de Wit',
                detail: 'sanne@example.com',
                person: true,
                onSelect() {},
              },
              {
                id: '2',
                title: 'Susan Aarts',
                detail: 'susan@example.com',
                person: true,
                onSelect() {},
              },
            ],
          },
          {
            title: 'Campaigns',
            items: [
              {
                id: '3',
                title: 'Sandstone weekend',
                detail: 'Live',
                icon: PathIcon,
                onSelect() {},
              },
            ],
          },
          {
            title: 'Settings',
            items: [{ id: '4', title: 'Users and roles', icon: GearSixIcon, onSelect() {} }],
          },
        ]}
      />
    </>
  );
});
