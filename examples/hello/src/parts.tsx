import { useEffect, useState } from 'react';

import {
  api,
  useApi,
  useUser,
  type ContactPartProps,
  type OpenEmail,
  type Parts,
} from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  Field,
  Form,
  List,
  ListItem,
  plural,
  Stack,
  toast,
  useWords,
} from '@vocator/ui-kit';

const words = {
  en: {
    say: 'Say hello',
    none: 'Nobody is greeted yet.',
    word: 'Word to greet with',
    wordHint: 'Such as hello or good morning.',
    save: 'Save',
    saved: 'Saved',
    hello: (name: string) => `Hello, ${name}!`,
    greetIn: (name: string) => `Add the block Greeting to say hello in “${name}”.`,
    greeted: (count: number) =>
      count
        ? plural('en', count, { one: 'Greeted once', other: `Greeted ${count} times` })
        : 'Not greeted yet',
  },
  nl: {
    say: 'Zeg hallo',
    none: 'Er is nog niemand gegroet.',
    word: 'Woord om te groeten',
    wordHint: 'Zoals hallo of goedemorgen.',
    save: 'Opslaan',
    saved: 'Opgeslagen',
    hello: (name: string) => `Hallo, ${name}!`,
    greetIn: (name: string) => `Voeg het blok Begroeting toe om hallo te zeggen in ‘${name}’.`,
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

/** A page in the settings of Vocator, which already shows the title. */
function HelloSettings() {
  const settings = useApi<{ word: string }>('/plugins/hello/settings');
  return (
    <Content {...settings} kind="form">
      {({ word }) => <WordForm saved={word} />}
    </Content>
  );
}

function WordForm({ saved }: { saved: string }) {
  const text = useWords(words);
  const [word, setWord] = useState(saved);

  async function save() {
    await api('/plugins/hello/settings', { method: 'PUT', json: { word } });
    toast({ title: text.saved });
  }

  return (
    <Form action={save}>
      <Field
        label={text.word}
        hint={text.wordHint}
        value={word}
        onChange={({ target }) => setWord(target.value)}
        maxLength={40}
        required
      />
      <Button>{text.save}</Button>
    </Form>
  );
}

/** Below Your account, and below the list of users. */
function Hello() {
  return <p>{useWords(words).hello(useUser().name)}</p>;
}

/** Below the editor of an email. */
function GreetInEmail({ email }: { email: OpenEmail }) {
  return <p>{useWords(words).greetIn(email.name)}</p>;
}

/** Has the parts of this plugin, by their key in the package.json. */
export const parts: Parts = {
  greet: { Part: GreetCard },
  // `load` gets all contacts on the page at once, so the list asks the server only once.
  greetings: { load, Cell: ({ value = 0 }: { value: number }) => value },
  latest: { Part: LatestGreetings },
  settings: { Part: HelloSettings },
  you: { Part: Hello },
  colleagues: { Part: Hello },
  email: { Part: GreetInEmail },
};
