import { PencilSimpleIcon, PlusIcon } from '@phosphor-icons/react';

import { Avatar, Button, IconButton, Page } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Every screen starts with this: the title, one sentence of explanation and the buttons.
 *
 * - The title names what is on the screen. One or two words are often enough.
 * - `actions` holds at most one `main` button, last in the row.
 * - `back` is for a screen inside another one.
 * - `before` is the picture of the person that the screen is about, and `count` is how many there are.
 * - `titleAction` is one small button for the title itself, such as to change the name.
 * - Use `surface="wine"` only when people are moving on this screen right now, as in a live campaign. Everything else is white.
 * - A plugin's screen is one `Page`. Vocator puts its menu around it.
 *
 * **With the keyboard and a screen reader**
 *
 * - The title is the one `h1` of the screen, and the title of the browser tab.
 */
const meta = preview.meta({
  title: 'Layout/Page',
  component: Page,
  parameters: { wide: true },
});

export const Playground = meta.story({
  args: {
    title: 'Courses',
    intro: '12 courses are open for booking.',
    children: 'What is on the screen goes here.',
  },
});

export const Examples = meta.story(function Example() {
  return (
    <Page
      title="Courses"
      intro="12 courses are open for booking."
      back="/"
      actions={
        <>
          <Button kind="second">Import</Button>
          <Button icon={PlusIcon}>New course</Button>
        </>
      }
    >
      <p>What is on the screen goes here.</p>
    </Page>
  );
});

export const ChangeTheName = meta.story({
  args: {
    title: 'Spring programme',
    intro: 'The draft is saved',
    back: '/',
    titleAction: <IconButton icon={PencilSimpleIcon} label="Rename" />,
    children: 'What is on the screen goes here.',
  },
});

export const OnePerson = meta.story({
  args: {
    title: 'Sanne de Wit',
    intro: 'sanne@dewit.example',
    back: '/',
    before: <Avatar name="Sanne de Wit" size={64} />,
    children: 'What is on the screen goes here.',
  },
});

export const HowMany = meta.story({
  args: { title: 'Contacts', count: '18,402 contacts', children: 'The list goes here.' },
});
