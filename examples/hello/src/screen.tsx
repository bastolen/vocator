import { useState } from 'react';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  Field,
  Form,
  List,
  ListItem,
  Page,
  Section,
  useWords,
} from '@vocator/ui-kit';

export { campaignSteps } from './greet-step-look.tsx';
export { setupSteps } from './first-greeting.tsx';
export { emailBlocks } from './greeting-look.tsx';
export { formQuestions } from './scale-look.tsx';
export { parts } from './parts.tsx';
export { fieldTypes } from './stars.tsx';

const words = {
  en: {
    title: 'Hello',
    name: 'Who do you want to greet?',
    say: 'Say hello',
    hello: (from: string, to: string, count: number) =>
      `${from} says hello to ${to}. That makes ${count} in total.`,
    latest: 'Latest greetings',
    none: 'Nobody is greeted yet',
  },
  nl: {
    title: 'Hallo',
    name: 'Wie wil je groeten?',
    say: 'Zeg hallo',
    hello: (from: string, to: string, count: number) =>
      `${from} zegt hallo tegen ${to}. Dat zijn er ${count} in totaal.`,
    latest: 'Laatste groeten',
    none: 'Er is nog niemand gegroet',
  },
};

interface Greeting {
  from: string;
  to: string;
  count: number;
}

export default function HelloScreen() {
  const text = useWords(words);
  const user = useUser();
  const [name, setName] = useState(user.name);
  const [greeting, setGreeting] = useState<Greeting>();
  const greetings = useApi<{ id: string; name: string }[]>('/plugins/hello/greetings');

  async function greet() {
    setGreeting(await api<Greeting>('/plugins/hello/greetings', { json: { name } }));
    greetings.reload();
  }

  return (
    <Page title={text.title}>
      {user.may('hello.greet') && (
        <Form action={greet}>
          <Field
            label={text.name}
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
          />
          <Button>{text.say}</Button>
        </Form>
      )}
      <p role="status">{greeting && text.hello(greeting.from, greeting.to, greeting.count)}</p>
      {user.may('hello.view') && (
        <Section title={text.latest}>
          <Content {...greetings} empty={<p>{text.none}</p>}>
            {(greetings) => (
              <List>
                {greetings.map(({ id, name }) => (
                  <ListItem key={id} title={name} />
                ))}
              </List>
            )}
          </Content>
        </Section>
      )}
    </Page>
  );
}
