import { NotePencilIcon, UsersIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import {
  ChoiceCards,
  ChoicesField,
  DateField,
  Field,
  FieldGroup,
  FormErrors,
  Page,
  Radios,
  Row,
  SaveBar,
  SliderField,
  Switch,
  TextArea,
  TimeField,
  toast,
} from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

const before = {
  start: 'segment',
  name: 'Spring open evening',
  reply: 'hello@',
  note: '',
  segments: ['1'],
  day: '2027-03-04',
  time: '09:00',
  again: 'once',
  share: 30,
  counting: true,
};

const segments = [
  { value: '1', label: 'Took a course before', detail: '1,204 people' },
  { value: '2', label: 'People near Utrecht', detail: '318 people' },
];

/**
 * A long form as a whole screen, with groups, all kinds of fields, errors and saving.
 *
 * - One column of fields, in the order people think about them.
 * - Saving checks everything at once. What is wrong shows at the top and at the field, and nothing that was filled in is lost.
 * - The save bar only shows when something is different.
 */
const meta = preview.meta({
  title: 'In use/FormScreen',
  parameters: { wide: true },
});

export const Examples = meta.story(function Example() {
  const [form, setForm] = useState({ ...before, name: '' });
  const [saved, setSaved] = useState(before);
  const [checked, setChecked] = useState(true);
  const set = (change: Partial<typeof before>) => setForm({ ...form, ...change });

  const wrong = {
    name: form.name ? undefined : 'Give the campaign a name.',
    reply: /@.+\../.test(form.reply)
      ? undefined
      : 'Add the part after the @, such as ateliernoord.nl.',
  };
  const errors = Object.entries(wrong).flatMap(([field, text]) => (text ? [{ field, text }] : []));

  function save() {
    setChecked(true);
    if (errors.length) {
      return;
    }
    setSaved(form);
    toast({ title: 'Campaign saved' });
  }

  return (
    <Page
      title="Campaign settings"
      intro="You can change these until the campaign is live."
      back="/"
    >
      {checked && <FormErrors errors={errors} />}
      <FieldGroup title="The campaign" intro="Only you and your colleagues see this.">
        <Field
          label="Name"
          name="name"
          value={form.name}
          onChange={(event) => set({ name: event.target.value })}
          error={checked ? wrong.name : undefined}
        />
        <TextArea
          label="Note, if you have one"
          rows={2}
          maxLength={200}
          value={form.note}
          onChange={(event) => set({ note: event.target.value })}
        />
      </FieldGroup>
      <FieldGroup title="Who gets in">
        <ChoiceCards
          label="People get in when"
          value={form.start}
          onChange={(start) => set({ start })}
          options={[
            {
              value: 'form',
              title: 'They do something',
              detail: 'Such as filling in a form.',
              icon: NotePencilIcon,
            },
            {
              value: 'segment',
              title: 'They are in a segment',
              detail: 'Everyone who is in it now.',
              icon: UsersIcon,
            },
          ]}
        />
        <ChoicesField
          label="Segments"
          options={segments}
          values={form.segments}
          onChange={(segments) => set({ segments })}
        />
        <Radios
          label="Can someone join twice?"
          value={form.again}
          onChange={(again) => set({ again })}
          options={[
            { value: 'once', label: 'No, only once' },
            { value: 'always', label: 'Yes, every time', detail: 'Each time starts its own run.' },
          ]}
        />
      </FieldGroup>
      <FieldGroup title="Sending">
        <Field
          label="Reply address"
          name="reply"
          type="email"
          value={form.reply}
          onChange={(event) => set({ reply: event.target.value })}
          error={checked ? wrong.reply : undefined}
        />
        <Row gap="normal">
          <DateField label="First day" value={form.day} onChange={(day) => set({ day })} />
          <TimeField
            label="Time"
            value={form.time}
            onChange={(event) => set({ time: event.target.value })}
          />
        </Row>
        <SliderField
          label="People who get the second version"
          value={form.share}
          onChange={(share) => set({ share })}
          step={5}
          format={(value) => `${value}%`}
        />
        <Switch
          label="Count opens and clicks"
          on={form.counting}
          onChange={(counting) => set({ counting })}
        />
      </FieldGroup>
      <SaveBar
        changed={JSON.stringify(form) !== JSON.stringify(saved)}
        onSave={save}
        onUndo={() => setForm(saved)}
      />
    </Page>
  );
});
