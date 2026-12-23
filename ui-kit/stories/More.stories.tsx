import { Checkbox, More } from '@vocator/ui-kit'
import preview from '../.storybook/preview.tsx'

/**
 * Hides what few people need, behind a line you can press.
 *
 * - The title says what is inside, not "Advanced".
 * - Never hide something that is wrong or required.
 *
 * **With the keyboard and a screen reader**
 *
 * - It is a button that opens and closes with Enter or Space.
 */
const meta = preview.meta({
  title: 'Navigation/More',
  component: More,
})

export const Playground = meta.story({
  args: { title: 'More settings', children: 'What most people can leave as it is.' },
})

export const Examples = meta.story(function Example() {
  return (
    <>
      <More title="Quiet hours and holidays" open>
        <Checkbox label="Do not send between 21:00 and 08:00" defaultChecked />
      </More>
      <More title="Who can change this campaign">Everyone with the role Marketer.</More>
    </>
  )
})
