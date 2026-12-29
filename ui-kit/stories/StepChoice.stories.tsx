import { ArmchairIcon, ClockIcon, EnvelopeSimpleIcon, TagIcon } from '@phosphor-icons/react';

import { Row, StepChoice } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * A step on the shelf, ready to be added to a campaign.
 *
 * - Plugins add their steps to the same shelf, under their own name.
 * - Two words at most: "Book a seat". Pick an icon that no other step has.
 */
const meta = preview.meta({
  title: 'Campaigns/StepChoice',
  component: StepChoice,
});

export const Examples = meta.story(function Example() {
  return (
    <Row>
      <StepChoice icon={EnvelopeSimpleIcon} title="Email" />
      <StepChoice icon={ClockIcon} title="Wait" />
      <StepChoice icon={TagIcon} title="Add a tag" />
      <StepChoice icon={ArmchairIcon} title="Book a seat" />
    </Row>
  );
});
