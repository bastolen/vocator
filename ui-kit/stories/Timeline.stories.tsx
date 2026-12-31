import {
  CursorClickIcon,
  DotsThreeIcon,
  EnvelopeOpenIcon,
  FunnelSimpleIcon,
  NoteIcon,
  PencilSimpleIcon,
  TagIcon,
} from '@phosphor-icons/react';

import { Changes, IconButton, Menu, Page, Row, Tag, Timeline } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * What happened, newest first, with a heading per day.
 *
 * - Say in the title what happened: "Opened Autumn open evening".
 * - Put who did it or what caused it in `why`. It has a column of its own in a wide timeline, and is under
 *   the title in a narrow one. A person gets their letters, anything automatic an icon.
 * - Everything that people need to understand it stays visible. Only put the rest in `fold`, such as what
 *   every value was, with `Changes` for a list of them.
 * - Put what someone wrote in `text`. Only the start of a long one shows.
 * - Right under the title of a screen, set `heading` to `h2`. Inside a `Section`, leave it out.
 * - Put what people can do with one line in `actions`, as a menu with three dots.
 * - Put something small that came with it in `labels`, such as "+5 Donor".
 * - Without `why`, use `person` when the title says who did it, and `icon` when it matters what it was.
 */
const meta = preview.meta({
  title: 'Data/Timeline',
  component: Timeline,
});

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
  );
});

/** With something small that came with it. In a narrow timeline it is under the title. */
export const WithLabels = meta.story(function Example() {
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
              why: { icon: EnvelopeOpenIcon, title: 'Autumn open evening' },
              labels: ['+5 Donor', '+15 Engagement'],
            },
            { id: '2', time: '09:40', icon: EnvelopeOpenIcon, title: 'Opened Autumn open evening' },
          ],
        },
      ]}
    />
  );
});

/** With who did it or what caused it, and with things to open. */
export const WithReasons = meta.story(function Example() {
  return (
    <Timeline
      days={[
        {
          title: 'Today',
          events: [
            {
              id: '1',
              time: '11:20',
              icon: FunnelSimpleIcon,
              title: 'Joined 2 segments',
              detail: (
                <Row>
                  <Tag wrap>Evening courses</Tag>
                  <Tag wrap>Lives near Utrecht</Tag>
                </Row>
              ),
              why: { icon: FunnelSimpleIcon, title: 'Fits the rules' },
            },
            {
              id: '2',
              time: '10:05',
              icon: TagIcon,
              title: 'Tags changed',
              detail: (
                <Row>
                  <Tag wrap change="added">
                    Ceramics
                  </Tag>
                  <Tag wrap change="removed">
                    Newsletter
                  </Tag>
                </Row>
              ),
              why: { person: 'Noor Visser', detail: 'Changed 1,250 contacts at once' },
            },
            {
              id: '3',
              time: '09:42',
              icon: PencilSimpleIcon,
              title: '2 details changed',
              detail: 'Phone, City',
              why: { person: 'Lotte Smit' },
              fold: {
                show: 'Show changes',
                hide: 'Hide changes',
                content: (
                  <Changes
                    items={[
                      { name: 'Phone', now: '+31 6 5550 1234', before: 'Was empty' },
                      { name: 'City', now: 'Utrecht', before: 'Was Amsterdam' },
                    ]}
                  />
                ),
              },
            },
            {
              id: '4',
              time: '09:30',
              icon: NoteIcon,
              title: 'Note',
              why: { person: 'Noor Visser' },
              text: 'Called about parking. Would like to come by car, and asked if there is a place near the entrance on Tuesday evening. Also asked if the studio is open in the holidays, if a friend can join for one evening, and if we can keep the clay of last week. I said that I would ask Daan and call back before the end of the week.',
            },
          ],
        },
      ]}
    />
  );
});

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
  );
});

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
              title: 'Note',
              why: { person: 'Noor Visser' },
              text: 'Called about parking.',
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
  );
});
