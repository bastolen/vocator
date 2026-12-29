import { useState } from 'react';

import { api, useApi, useUser, type SetupSteps } from '@vocator/plugin-kit/screen';
import { Button, Content, Field, Form, useWords } from '@vocator/ui-kit';

const words = {
  en: {
    about: 'Greet someone, to see that the plugin works.',
    name: 'Who do you want to greet?',
    say: 'Say hello',
    greeted: (name: string) => `You greeted ${name}.`,
  },
  nl: {
    about: 'Begroet iemand, om te zien dat de plugin werkt.',
    name: 'Wie wil je groeten?',
    say: 'Zeg hallo',
    greeted: (name: string) => `Je hebt ${name} begroet.`,
  },
};

/** A step of the setup. `addSetupStep` in server.ts says when it is done. */
function FirstGreeting({ onDone }: { onDone: () => void }) {
  const text = useWords(words);
  const user = useUser();
  const [name, setName] = useState(user.name);
  const greetings = useApi<{ id: string; name: string }[]>('/plugins/hello/greetings');

  async function greet() {
    await api('/plugins/hello/greetings', { json: { name } });
    onDone();
  }

  const form = (
    <Form action={greet}>
      <p>{text.about}</p>
      <Field
        label={text.name}
        value={name}
        onChange={(event) => setName(event.target.value)}
        required
      />
      <Button>{text.say}</Button>
    </Form>
  );
  return (
    <Content {...greetings} empty={form}>
      {([last]) => <p>{last && text.greeted(last.name)}</p>}
    </Content>
  );
}

export const setupSteps: SetupSteps = { first: { Step: FirstGreeting } };
