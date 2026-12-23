import { CursorClickIcon, EnvelopeOpenIcon } from '@phosphor-icons/react'
import { Timeline } from '@vocator/ui-kit'
import preview from '../.storybook/preview.tsx'

/**
 * What happened, newest first, with a heading per day.
 *
 * - Start each line with what someone did: "Opened Autumn open evening".
 * - Use `person` when it matters who did it, and `icon` when it matters what it was.
 */
const meta = preview.meta({
  title: 'Data/Timeline',
  component: Timeline,
})

export const Examples = meta.story(function Example() {
  return (
    <Timeline
      days={[
        {
          title: 'Today',
          events: [
            {
              id: '1',
              time: '09:42',
              icon: CursorClickIcon,
              title: 'Clicked “See the courses”',
              detail: 'In Autumn open evening',
            },
            { id: '2', time: '09:40', icon: EnvelopeOpenIcon, title: 'Opened Autumn open evening' },
          ],
        },
        {
          title: 'Yesterday',
          events: [
            {
              id: '3',
              time: '16:05',
              person: 'Noor Visser',
              title: 'Noor added a note',
              detail: 'Would like to come with a friend.',
            },
          ],
        },
      ]}
    />
  )
})
