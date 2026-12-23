import { Label, Row, Tag } from '@vocator/ui-kit'
import preview from '../.storybook/preview.tsx'

/**
 * A word that someone gave to a contact, an email or a campaign.
 *
 * - Tags have small corners. Only people are fully round.
 * - Give it `onRemove` only where someone is editing.
 * - For a word that Vocator or a plugin gives, such as "Plugin" or "Beta", use `Label`.
 */
const meta = preview.meta({
  title: 'Labels/Tag',
  component: Tag,
})

export const Playground = meta.story({
  args: { children: 'Ceramics' },
})

export const Examples = meta.story(function Example() {
  return (
    <Row>
      <Tag>Ceramics</Tag>
      <Tag>Evening course</Tag>
      <Tag onRemove={() => {}}>Newsletter</Tag>
      <Label>Plugin</Label>
    </Row>
  )
})
