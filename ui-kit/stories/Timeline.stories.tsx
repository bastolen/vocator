import { CursorClickIcon, DotsThreeIcon, EnvelopeOpenIcon, NoteIcon } from '@phosphor-icons/react'
import { IconButton, Menu, Page, Timeline } from '@vocator/ui-kit'
import preview from '../.storybook/preview.tsx'

/**
 * What happened, newest first, with a heading per day.
 *
 * - Start each line with what someone did: "Opened Autumn open evening".
 * - Right under the title of a screen, set `heading` to `h2`. Inside a `Section`, leave it out.
 * - Put what people can do with one line in `actions`, as a menu with three dots.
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

/** Everything on a screen, with more than one line about what changed. */
export const OnAScreen = meta.story(function Example() {
  return (
    <Page title="Activity">
      <Timeline
        heading="h2"
        days={[
          {
            title: 'Today',
            events: [
              {
                id: '1',
                time: '09:42',
                person: 'Noor Visser',
                title: 'Noor Visser changed the role of Lotte Smit',
                detail: (
                  <>
                    <span className="block">Role: from Editor to Marketer</span>
                    <span className="block">IP address 203.0.113.5</span>
                  </>
                ),
              },
            ],
          },
        ]}
      />
    </Page>
  )
})

/** A line that people can change. The label of the button says which line it is for. */
export const WithActions = meta.story(function Example() {
  return (
    <Timeline
      days={[
        {
          title: 'Today',
          events: [
            {
              id: '1',
              time: '11:20',
              icon: NoteIcon,
              title: 'Noor Visser wrote a note',
              detail: 'Called about parking.',
              actions: (
                <Menu
                  align="end"
                  items={[
                    { label: 'Edit note', onSelect: () => {} },
                    { label: 'Delete note', danger: true, onSelect: () => {} },
                  ]}
                  trigger={(open) => (
                    <IconButton {...open} icon={DotsThreeIcon} label="More for the note of 11:20" />
                  )}
                />
              ),
            },
            { id: '2', time: '09:40', icon: EnvelopeOpenIcon, title: 'Opened Autumn open evening' },
          ],
        },
      ]}
    />
  )
})
