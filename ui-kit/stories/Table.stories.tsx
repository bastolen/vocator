import { DotsThreeIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { Activity, IconButton, Pages, Person, Stack, Status, Table } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

const people = [
  {
    id: '1',
    name: 'Sanne de Wit',
    email: 'sanne@example.com',
    weeks: [0, 2, 1, 4, 3, 5],
    runs: 3,
    ok: true,
  },
  {
    id: '2',
    name: 'Joris Bakker',
    email: 'joris@example.com',
    weeks: [1, 0, 0, 2, 1, 0],
    runs: 1,
    ok: true,
  },
  {
    id: '3',
    name: 'Mila Jansen',
    email: 'mila@example.com',
    weeks: [3, 2, 0, 0, 0, 0],
    runs: 12,
    ok: false,
  },
];

/**
 * People or things in rows, to compare them.
 *
 * - The first column names the row and opens it.
 * - Put numbers to the right with `align="right"`.
 * - Mark columns that matter less with `hideOnPhone`.
 * - `selected` and `onSelect` add checkboxes. Show a `BulkBar` when something is selected.
 * - `empty` takes an `Empty`, so the table never shows only a heading.
 * - `Pages` goes under a table that does not fit on one screen.
 *
 * **With the keyboard and a screen reader**
 *
 * - Give it a `label`, which says what is in it, and a `rowLabel`, which names the checkboxes.
 * - The heading of a sorted column says which way it is sorted.
 * - When it is too wide for the screen, the keyboard can reach it and scroll it with the arrow keys.
 */
const meta = preview.meta({
  title: 'Data/Table',
  component: Table,
});

export const Examples = meta.story(function Example() {
  const [selected, setSelected] = useState(['1']);
  const [sort, setSort] = useState({ id: 'name', down: false });
  const [page, setPage] = useState(1);
  return (
    <Stack>
      <Table
        label="Contacts"
        rows={people}
        rowId={(person) => person.id}
        rowLabel={(person) => person.name}
        selected={selected}
        onSelect={setSelected}
        sort={sort}
        onSort={setSort}
        columns={[
          {
            id: 'name',
            title: 'Name',
            sortable: true,
            cell: (person) => <Person name={person.name} detail={person.email} size={34} />,
          },
          {
            id: 'activity',
            title: 'Past weeks',
            hideOnPhone: true,
            cell: (person) => <Activity weeks={person.weeks} />,
          },
          {
            id: 'runs',
            title: 'Campaigns',
            align: 'right',
            hideOnPhone: true,
            sortable: true,
            cell: (person) => person.runs,
          },
          {
            id: 'email',
            title: 'Email',
            cell: (person) =>
              person.ok ? (
                <Status tone="good">Can get email</Status>
              ) : (
                <Status tone="quiet">Opted out</Status>
              ),
          },
          {
            id: 'more',
            title: 'More',
            hideTitle: true,
            align: 'right',
            cell: (person) => <IconButton icon={DotsThreeIcon} label={`More for ${person.name}`} />,
          },
        ]}
      />
      <Pages page={page} pageSize={50} total={2310} onPage={setPage} />
    </Stack>
  );
});
