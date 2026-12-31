import {
  EnvelopeSimpleIcon,
  FlowArrowIcon,
  GearSixIcon,
  UserPlusIcon,
} from '@phosphor-icons/react';
import { useState, type ComponentProps } from 'react';
import { expect, fn, screen, waitFor, within } from 'storybook/test';

import { FindAnything, FindButton, FindField, type FoundGroup } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Finds a contact, a campaign, a setting or a screen from anywhere.
 *
 * - Vocator shows it. A plugin adds a group of its own with `addSearchGroup`, and does not need this component.
 * - `FindButton` opens it from the top bar, and `FindField` from the menu on a phone. Vocator also listens to ⌘K, or Ctrl K on Windows and Linux.
 * - Group results by kind, with the best one on top. A group has five results at most, and `isMore` is for the line below them that opens the whole list.
 * - What matches is bold and underlined. `marks` says where that is.
 * - Before someone types, show the main screens and what they can start. Leave out `count` then.
 * - On a phone it fills the screen, and has a button to close it.
 *
 * **With the keyboard and a screen reader**
 *
 * - The focus stays in the field. The arrow keys move through the results, and Enter opens one. ⌘ Enter opens it in a new tab, and so does a click with ⌘.
 * - Escape closes it, and the focus goes back to where it was.
 * - How much was found is read aloud, and so are the group and the name of the result that is active.
 */
const meta = preview.meta({
  title: 'Overlays/FindAnything',
  component: FindAnything,
  subcomponents: { FindButton, FindField },
});

const groups: FoundGroup[] = [
  {
    title: 'Contacts',
    items: [
      { id: '1', title: 'Sanne de Wit', detail: 'sanne@example.com', person: true, to: '/1' },
      { id: '2', title: 'Susan Aarts', detail: 'susan@example.com', person: true, to: '/2' },
      { id: 'all', title: 'All contacts with “san”', isMore: true, to: '/contacts' },
    ],
  },
  {
    title: 'Campaigns',
    items: [
      {
        ...{ id: '3', title: 'Thousand and one', detail: 'Live, 68 people in it now' },
        ...{ icon: FlowArrowIcon, to: '/3' },
      },
    ],
  },
  {
    title: 'Settings',
    items: [
      {
        ...{ id: '4', title: 'Sandbox', detail: 'Settings, Email' },
        ...{ icon: GearSixIcon, to: '/4' },
      },
    ],
  },
];
const starts: FoundGroup = {
  title: 'Do something',
  items: [
    { id: '5', title: 'New contact', icon: UserPlusIcon, to: '/new-contact' },
    { id: '6', title: 'New email', icon: EnvelopeSimpleIcon, to: '/new-email' },
  ],
};

/** Vocator also finds words in another order and without accents. */
function marksOf(query: string) {
  return (text: string): [number, number][] => {
    const at = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1;
    return at < 0 ? [] : [[at, at + query.length]];
  };
}

function Try(props: Partial<ComponentProps<typeof FindAnything>>) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('san');
  const found = groups
    .map(({ title, items }) => ({
      title,
      items: items.filter(
        ({ title, detail = '' }) => marksOf(query)(title).length || marksOf(query)(detail).length,
      ),
    }))
    .filter(({ items }) => items.length);
  const count = found.flatMap(({ items }) => items).filter(({ isMore }) => !isMore).length;
  return (
    <>
      <div data-surface="wine" className="flex justify-end rounded-card bg-wine p-3">
        <FindButton keys="⌘K" onClick={() => setOpen(true)} />
      </div>
      <FindAnything
        open={open}
        onClose={() => setOpen(false)}
        query={query}
        onQuery={setQuery}
        marks={marksOf(query)}
        groups={query ? found : [starts]}
        count={query ? count : undefined}
        {...props}
      />
    </>
  );
}

export const Examples = meta.story(() => <Try />);

/** When a part does not answer in time, the rest is still there. */
export const PartIsMissing = meta.story(() => (
  <Try problem="These could not be searched: Orders. Try again in a moment." />
));

/** At the top of the menu on a phone. */
export const OnAPhone = meta.story({
  globals: { viewport: { value: 'mobile1' } },
  render: function Example() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <FindField onClick={() => setOpen(true)} />
        <FindAnything
          open={open}
          onClose={() => setOpen(false)}
          query="san"
          onQuery={() => {}}
          marks={marksOf('san')}
          groups={groups}
          count={4}
        />
      </>
    );
  },
});

const chosen = fn();

export const WithTheKeyboard = meta.story({
  tags: ['!autodocs'],
  render: function Example() {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          Search
        </button>
        <FindAnything
          {...{ open, query, onQuery: setQuery }}
          onClose={() => setOpen(false)}
          marks={marksOf(query)}
          count={query ? 1 : undefined}
          groups={[
            {
              title: 'Contacts',
              items: [
                { id: '1', title: 'Sanne de Wit', person: true, onSelect: () => chosen('Sanne') },
                { id: '2', title: 'Susan Aarts', person: true, onSelect: () => chosen('Susan') },
              ],
            },
          ]}
        />
      </>
    );
  },
  play: async ({ canvas, userEvent }) => {
    chosen.mockClear();
    const button = canvas.getByRole('button', { name: 'Search' });
    await userEvent.click(button);
    const field = await screen.findByRole('combobox', { name: 'Find anything' });
    await expect(field).toHaveFocus();
    const group = within(screen.getByRole('group', { name: 'Contacts' }));
    const [first, second] = group.getAllByRole('option');
    await expect(field).toHaveAttribute('aria-activedescendant', first?.id);

    await userEvent.keyboard('san');
    await expect(screen.getAllByText('San', { selector: 'mark' })).toHaveLength(1);
    await expect(screen.getAllByRole('status')[0]).toHaveTextContent('1 result');

    await userEvent.keyboard('{ArrowDown}');
    await expect(second).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{ArrowDown}');
    await expect(first).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{ArrowUp}{Enter}');
    await expect(chosen).toHaveBeenCalledWith('Susan');
    await waitFor(() => expect(button).toHaveFocus());
    await expect(chosen).toHaveBeenCalledOnce();
  },
});
