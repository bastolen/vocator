import { useEffect, useState } from 'react';

import { api, type ContactPartProps, type Parts } from '@vocator/plugin-kit/screen';
import { Button, List, ListItem, plural, Stack, useWords } from '@vocator/ui-kit';

const words = {
  en: {
    say: 'Say hello',
    none: 'Nobody is greeted yet.',
    greeted: (count: number) =>
      count
        ? plural('en', count, { one: 'Greeted once', other: `Greeted ${count} times` })
        : 'Not greeted yet',
  },
  nl: {
    say: 'Zeg hallo',
    none: 'Er is nog niemand gegroet.',
    greeted: (count: number) =>
      count
        ? plural('nl', count, { one: 'Eén keer begroet', other: `${count} keer begroet` })
        : 'Nog niet begroet',
  },
};

const load = (ids: string[]) =>
  api<Record<string, number>>('/plugins/hello/contacts', { json: { ids } });

/** A card on the page of a contact. */
function GreetCard({ contact, reload }: ContactPartProps) {
  const text = useWords(words);
  const [count, setCount] = useState<number>();
  useEffect(() => {
    void load([contact.id]).then((greetings) => setCount(greetings[contact.id] ?? 0));
  }, [contact.id]);

  async function greet() {
    const path = `/plugins/hello/contacts/${contact.id}/greet`;
    const { greetings } = await api<{ greetings: number }>(path, { method: 'POST' });
    setCount(greetings);
    // Also shows the greeting in the timeline.
    reload();
  }

  return (
    <Stack>
      <p role="status">{count !== undefined && text.greeted(count)}</p>
      <Button kind="second" onClick={greet} className="self-start">
        {text.say}
      </Button>
    </Stack>
  );
}

/** A part of the dashboard. `data` is what `addDashboardPart` in server.ts gives. */
function LatestGreetings({ data }: { data: { id: string; name: string }[] }) {
  const text = useWords(words);
  if (!data.length) {
    return <p>{text.none}</p>;
  }
  return (
    <List>
      {data.map(({ id, name }) => (
        <ListItem key={id} title={name} />
      ))}
    </List>
  );
}

/** Has the parts of this plugin, by their key in the package.json. */
export const parts: Parts = {
  greet: { Part: GreetCard },
  // `load` gets all contacts on the page at once, so the list asks the server only once.
  greetings: { load, Cell: ({ value = 0 }: { value: number }) => value },
  latest: { Part: LatestGreetings },
};
