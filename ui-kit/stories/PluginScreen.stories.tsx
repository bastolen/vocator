import { CalendarPlusIcon, PlusIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import {
  Bars,
  Button,
  Columns,
  Dialog,
  Field,
  Figure,
  Notice,
  Page,
  Row,
  SearchField,
  Section,
  Status,
  Table,
  TextLink,
  toast,
} from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

const courses = [
  { id: '1', name: 'Ceramics for beginners', starts: '14 January', taken: 12, seats: 12 },
  { id: '2', name: 'Screen printing', starts: '20 January', taken: 9, seats: 14 },
  { id: '3', name: 'Bookbinding', starts: '3 February', taken: 2, seats: 10 },
];
const bookings = [4, 6, 3, 9, 12, 5, 2, 7, 9, 11, 6, 14, 16, 13];

/**
 * A whole plugin screen, made only of the default components and without any CSS of its own.
 *
 * Copy it as a start for your own plugin. Vocator puts the top menu around it.
 */
const meta = preview.meta({
  title: 'In use/PluginScreen',
  parameters: { wide: true },
});

export const Examples = meta.story(function Example() {
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  const found = courses.filter((course) => course.name.toLowerCase().includes(query.toLowerCase()));

  function add() {
    setAdding(false);
    toast({ title: 'Course added', action: { label: 'Undo', onClick() {} } });
  }

  return (
    <Page
      title="Courses"
      intro="Bookings from your calendar, ready to use in campaigns."
      actions={
        <Button icon={PlusIcon} onClick={() => setAdding(true)}>
          New course
        </Button>
      }
    >
      <Notice tone="wait" title="Ceramics is full.">
        The campaign “Autumn courses” still invites people to it.
      </Notice>
      <Columns>
        <Row gap="large">
          <Figure value="117" label="bookings this month" />
          <Figure value="13" label="free seats" />
        </Row>
        <Bars
          label="Bookings per day"
          height={90}
          bars={bookings.map((value, index) => ({ label: `${index + 1} January`, value }))}
        />
      </Columns>
      <Section
        title="Open for booking"
        actions={
          <SearchField
            label="Search courses"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        }
      >
        <Table
          label="Courses"
          rows={found}
          rowId={(course) => course.id}
          columns={[
            {
              id: 'name',
              title: 'Course',
              cell: (course) => (
                <TextLink to={`/plugins/courses/${course.id}`}>{course.name}</TextLink>
              ),
            },
            { id: 'starts', title: 'Starts', cell: (course) => course.starts },
            {
              id: 'seats',
              title: 'Booked',
              align: 'right',
              cell: (course) => `${course.taken} of ${course.seats}`,
            },
            {
              id: 'state',
              title: 'Status',
              hideOnPhone: true,
              cell: (course) =>
                course.taken === course.seats ? (
                  <Status tone="wait">Full</Status>
                ) : (
                  <Status tone="good">Open</Status>
                ),
            },
          ]}
          empty={<p>No course is called “{query}”.</p>}
        />
      </Section>
      <Dialog
        width="medium"
        open={adding}
        onClose={() => setAdding(false)}
        onSubmit={add}
        icon={CalendarPlusIcon}
        title="New course"
        actions={
          <>
            <Button type="button" kind="quiet" onClick={() => setAdding(false)}>
              Cancel
            </Button>
            <Button>Add course</Button>
          </>
        }
      >
        <Field label="Name" required />
        <Field label="Seats" type="number" min={1} defaultValue={12} />
      </Dialog>
    </Page>
  );
});
