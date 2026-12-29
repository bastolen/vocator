import { PlusIcon } from '@phosphor-icons/react';

import { MergeField, Row } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Stands for a piece of text that is different for each person, such as a first name.
 *
 * - Show the name of the field, never its code.
 * - Give it an `onClick` in the list people add fields from.
 */
const meta = preview.meta({
  title: 'Fields/MergeField',
  component: MergeField,
});

export const Examples = meta.story(function Example() {
  return (
    <Row gap="large">
      <span>
        Hi <MergeField>First name</MergeField>, your course starts on{' '}
        <MergeField>Start date</MergeField>.
      </span>
      <MergeField icon={PlusIcon} onClick={() => {}}>
        City
      </MergeField>
    </Row>
  );
});
