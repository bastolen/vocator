import { useState } from 'react';
import { expect, waitFor } from 'storybook/test';

import { MergeTextField, Stack, type TextPart } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';
import { sure } from '../src/components/sure.ts';

const fields = [
  { id: 'contact:first_name', label: 'First name', group: 'Contact' },
  { id: 'contact:city', label: 'City', group: 'Contact' },
];
/** Each source has its own heading. */
const twoSources = [...fields, { id: 'event:title', label: 'Event title', group: 'Event' }];

/**
 * Text with places that are filled in for each person, such as a first name.
 *
 * - The value is a list of texts and fields. In the text, a field is a tag that starts with its
 *   source: {{contact:first_name|there}}.
 * - What comes after the | is for people of whom you do not know it.
 *
 * **With the keyboard and a screen reader**
 *
 * - Type {{ to choose a field from a list, which gets shorter as you type. The arrow keys and Enter
 *   choose, and Escape closes the list. The button above the text does the same.
 * - After that, you type what to use when it is empty. Enter, Tab or }} goes on after the tag.
 * - A tag is normal text, so you change it, copy it and undo it like any other text.
 * - A tag that is not a field gets another look, and a message below the text.
 * - A field that you add is read aloud.
 */
const meta = preview.meta({
  title: 'Fields/MergeTextField',
  component: MergeTextField,
});

export const Examples = meta.story(function Example() {
  const [subject, setSubject] = useState<TextPart[]>([{ type: 'text', text: 'Clay evenings' }]);
  const [text, setText] = useState<TextPart[]>([
    { type: 'text', text: 'Hi ' },
    { type: 'field', field: 'contact:first_name', fallback: 'there' },
    { type: 'text', text: ',\n\nWe start again in March.' },
  ]);
  return (
    <Stack className="max-w-lg">
      <MergeTextField
        label="Subject"
        hint="Up to 50 letters fit on a phone."
        fields={fields}
        value={subject}
        onChange={setSubject}
      />
      <MergeTextField multiline label="Text" fields={fields} value={text} onChange={setText} />
      <MergeTextField
        label="Button"
        error="Write what the button says."
        fields={fields}
        value={[]}
        onChange={() => {}}
      />
    </Stack>
  );
});

// `userEvent` does not type in this kind of field, so the browser does it.
const type = (text: string) => document.execCommand('insertText', false, text);
const goTo = (element: HTMLElement, at = element.textContent.length) => {
  element.focus();
  sure(getSelection()).collapse(element.firstChild ?? element, at);
};

export const AddsAField = Examples.extend({
  tags: ['!autodocs'],
  play: async ({ canvas, userEvent }) => {
    const subject = canvas.getByRole('textbox', { name: 'Subject' });
    await userEvent.click(canvas.getByRole('button', { name: 'Add a merge tag: Subject' }));
    await userEvent.click(sure(canvas.getAllByRole('menuitem', { name: 'City' })[0]));
    await waitFor(() => expect(subject).toHaveTextContent('Clay evenings{{contact:city|}}'));
    await expect(canvas.getAllByRole('status')[0]).toHaveTextContent('City added');
    await expect(subject).toHaveFocus();
    // The cursor is at the text for when it is empty.
    type('town');
    await userEvent.keyboard('{Enter}');
    type('!');
    await expect(subject).toHaveTextContent('Clay evenings{{contact:city|town}}!');
  },
});

export const TypesAField = Examples.extend({
  tags: ['!autodocs'],
  play: async ({ canvas, userEvent }) => {
    const subject = canvas.getByRole('textbox', { name: 'Subject' });
    goTo(subject);
    type(' me@ {');
    await expect(canvas.queryByRole('listbox')).toBeNull();
    type('{');
    await waitFor(() => expect(canvas.getAllByRole('option')).toHaveLength(2));
    type('ci');
    await waitFor(() => expect(canvas.getAllByRole('option')).toHaveLength(1));
    const option = canvas.getByRole('option', { name: 'City' });
    await expect(subject).toHaveAttribute('aria-activedescendant', option.id);
    await userEvent.keyboard('{Enter}');
    await expect(subject).toHaveTextContent('Clay evenings me@ {{contact:city|}}');
    await expect(canvas.queryByRole('listbox')).toBeNull();
    type('town');
    type('}');
    type('}');
    await waitFor(() => expect(subject.textContent).toMatch(/town}}$/));

    // A | also takes the one that is marked.
    type(' {{fi');
    await waitFor(() => expect(canvas.getAllByRole('option')).toHaveLength(1));
    type('|');
    await waitFor(() => expect(subject).toHaveTextContent('{{contact:first_name|}}'));
    type('dear friend');
    await userEvent.tab();
    await expect(subject).toHaveFocus();
    type('.');
    await expect(subject).toHaveTextContent(
      'Clay evenings me@ {{contact:city|town}} {{contact:first_name|dear friend}}.',
    );

    // Another field in the same tag keeps the words.
    goTo(subject, 'Clay evenings me@ {{c'.length);
    document.execCommand('delete');
    type('f');
    await waitFor(() => expect(canvas.getByRole('option', { name: 'First name' })).toBeVisible());
    await userEvent.keyboard('{Enter}');
    await expect(subject).toHaveTextContent(
      'me@ {{contact:first_name|town}} {{contact:first_name|dear friend}}.',
    );
  },
});

export const HasAWrongTag = Examples.extend({
  tags: ['!autodocs'],
  play: async ({ canvas, userEvent }) => {
    const subject = canvas.getByRole('textbox', { name: 'Subject' });
    goTo(subject);
    // After Escape the list stays closed for this word.
    type(' {{');
    await waitFor(() => expect(canvas.getByRole('listbox')).toBeVisible());
    await userEvent.keyboard('{Escape}');
    type('town}}');
    await expect(canvas.queryByRole('listbox')).toBeNull();
    await waitFor(() => expect(subject).toHaveAttribute('aria-invalid', 'true'));
    await expect(canvas.getByText(/There is no merge tag {{town}}/)).toBeVisible();
    await expect(subject).toHaveTextContent('Clay evenings {{town}}');
  },
});

/** Fields of a plugin come after those of contacts. */
export const HasMoreSources = meta.story({
  tags: ['!autodocs'],
  render: function HasMoreSources() {
    const [value, setValue] = useState<TextPart[]>([
      { type: 'field', field: 'webshop:last_order', fallback: '' },
      { type: 'field', field: 'contact:shoe_size', fallback: '' },
    ]);
    return <MergeTextField label="Text" fields={twoSources} value={value} onChange={setValue} />;
  },
  play: async ({ canvas, userEvent }) => {
    // A contact does not have this field any more.
    const field = canvas.getByRole('textbox', { name: 'Text' });
    await expect(canvas.getByText(/There is no merge tag {{contact:shoe_size}}/)).toBeVisible();
    // The other one can come with a campaign.
    await expect(canvas.queryByText(/There is no merge tag {{webshop:/)).toBeNull();
    goTo(field, 0);
    document.execCommand('selectAll');
    type('{{');
    await waitFor(() => expect(canvas.getByRole('group', { name: 'Event' })).toBeVisible());
    type('event:t');
    await waitFor(() => expect(canvas.getAllByRole('option')).toHaveLength(1));
    await userEvent.keyboard('{Enter}');
    await expect(field).toHaveTextContent('{{event:title|}}');

    canvas.getByRole('button', { name: 'Add a merge tag: Text' }).focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(canvas.getByRole('menuitem', { name: 'First name' })).toHaveFocus());
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    await expect(canvas.getByRole('menuitem', { name: 'Event title' })).toHaveFocus();
  },
});

/** A part of a longer form is often a group. The menu has to work there as well. */
export const InAGroup = meta.story({
  tags: ['!autodocs'],
  render: function InAGroup() {
    const [value, setValue] = useState<TextPart[]>([]);
    return (
      <div role="group" aria-label="Heading">
        <MergeTextField label="Text" fields={fields} value={value} onChange={setValue} />
      </div>
    );
  },
  play: async ({ canvas, userEvent }) => {
    canvas.getByRole('button', { name: 'Add a merge tag: Text' }).focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(canvas.getByRole('menuitem', { name: 'First name' })).toHaveFocus());
    await userEvent.keyboard('{ArrowDown}{Enter}');
    const field = canvas.getByRole('textbox', { name: 'Text' });
    await waitFor(() => expect(field).toHaveTextContent('{{contact:city|}}'));
  },
});
