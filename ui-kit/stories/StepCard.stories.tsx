import { ArrowsSplitIcon, ClockIcon, EnvelopeSimpleIcon, TrashIcon } from '@phosphor-icons/react';
import { fn } from 'storybook/test';

import { Row, Stack, StepCard, StepPlus, StepTile, Surface } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * A step in a campaign that does something for a person.
 *
 * - `StepCard` is for steps people notice, such as an email. `StepTile` is smaller, for waiting and splitting.
 * - `kind` is what it does, `title` is the name the user gave it.
 * - `when` is there for a step that does not happen right away.
 * - `problem` says what is missing. The mark shows at once, and a screen reader reads the text.
 * - `warning` is for a step that is right but has a big effect, such as one that nobody can undo.
 * - `StepPlus` adds a step: dashed at the end of a path, and small with `between` on a line.
 * - `result` and `waiting` only show in a live campaign, with real numbers. `waiting` hangs below the step, so leave room there.
 * - They stay readable on wine and on white, so a step never changes when a campaign goes live.
 */
const meta = preview.meta({
  title: 'Campaigns/StepCard',
  component: StepCard,
});

export const Playground = meta.story({
  args: {
    icon: EnvelopeSimpleIcon,
    kind: 'Email',
    title: 'Invitation',
    result: '58% opened',
    onClick: fn(),
  },
});

export const Examples = meta.story(function Example() {
  return (
    <Stack>
      <Surface on="wine">
        <Row gap="large">
          <StepCard
            icon={EnvelopeSimpleIcon}
            kind="Email"
            title="Autumn open evening"
            result="58% opened"
          />
          <StepCard
            icon={TrashIcon}
            kind="Contact"
            title="Delete contact"
            warning="Can’t be undone"
            result="12 runs"
          />
          <div className="pb-14">
            <StepTile icon={ClockIcon} title="3 days" waiting={96} />
          </div>
          <StepTile icon={ArrowsSplitIcon} title="Booked?" selected />
        </Row>
      </Surface>
      <Row gap="large">
        <StepCard icon={EnvelopeSimpleIcon} kind="Email" title="A last reminder" selected />
        <StepTile icon={ClockIcon} title="1 week" />
        <StepPlus aria-label="Add a step at the end" />
      </Row>
      <Row gap="large">
        <StepCard
          icon={EnvelopeSimpleIcon}
          kind="Email"
          title="See you tomorrow"
          when="After 2 days, Mon to Fri, 09:00 to 17:00"
        />
        <StepCard icon={EnvelopeSimpleIcon} kind="Email" title="Email" problem="Choose an email." />
        <StepTile icon={ClockIcon} title="Wait" problem="Choose a date to wait for." />
        <StepPlus between aria-label="Add a step here" className="opacity-100" />
      </Row>
    </Stack>
  );
});
