import { ArrowsSplitIcon, ClockIcon, EnvelopeSimpleIcon } from '@phosphor-icons/react'
import { Row, Stack, StepCard, StepTile, Surface } from '@vocator/ui-kit'
import { fn } from 'storybook/test'
import preview from '../.storybook/preview.tsx'

/**
 * A step in a campaign that does something for a person.
 *
 * - `StepCard` is for steps people notice, such as an email. `StepTile` is smaller, for waiting and splitting.
 * - `kind` is what it does, `title` is the name the user gave it.
 * - `result` and `waiting` only show in a live campaign, with real numbers.
 * - They stay readable on wine and on white, so a step never changes when a campaign goes live.
 */
const meta = preview.meta({
  title: 'Campaigns/StepCard',
  component: StepCard,
})

export const Playground = meta.story({
  args: {
    icon: EnvelopeSimpleIcon,
    kind: 'Email',
    title: 'Invitation',
    result: '58% opened',
    onClick: fn(),
  },
})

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
          <StepTile icon={ClockIcon} title="3 days" waiting={96} />
          <StepTile icon={ArrowsSplitIcon} title="Booked?" selected />
        </Row>
      </Surface>
      <Row gap="large">
        <StepCard icon={EnvelopeSimpleIcon} kind="Email" title="A last reminder" selected />
        <StepTile icon={ClockIcon} title="1 week" />
      </Row>
    </Stack>
  )
})
