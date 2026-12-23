import { ClockIcon } from '@phosphor-icons/react'
import { Button, NumberField, SidePanel, Switch } from '@vocator/ui-kit'
import preview from '../.storybook/preview.tsx'

/**
 * Shows what you selected, next to the list or canvas where you selected it.
 *
 * - Keep the canvas usable while the panel is open.
 * - Changes are saved as you go, so the panel needs no save button.
 * - Put deleting at the bottom, on the left.
 */
const meta = preview.meta({
  title: 'Layout/SidePanel',
  component: SidePanel,
  parameters: { wide: true },
})

export const Examples = meta.story(function Example() {
  return (
    <SidePanel
      title="Wait"
      icon={ClockIcon}
      onClose={() => {}}
      footer={<Button kind="quiet">Delete step</Button>}
    >
      <NumberField label="How long" defaultValue={3} unit="days" />
      <Switch label="Only on working days" on onChange={() => {}} />
    </SidePanel>
  )
})
