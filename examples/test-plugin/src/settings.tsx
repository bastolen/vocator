import { useState } from 'react';

import { api, useApi } from '@vocator/plugin-kit/screen';
import { Button, Content, Field, Form, toast, useWords } from '@vocator/ui-kit';

import { words } from './words.ts';

const path = '/plugins/test-plugin/settings';

export function SpamSettings() {
  const settings = useApi<{ spamWord: string }>(path);
  return <Content {...settings}>{({ spamWord }) => <SpamForm first={spamWord} />}</Content>;
}

function SpamForm({ first }: { first: string }) {
  const text = useWords(words);
  const [spamWord, setSpamWord] = useState(first);
  async function save() {
    await api(path, { method: 'PUT', json: { spamWord } });
    toast({ title: text.changed });
  }
  return (
    <Form action={save}>
      <Field
        label={text.spamWord}
        value={spamWord}
        maxLength={100}
        onChange={({ target }) => setSpamWord(target.value)}
        required
      />
      <Button>{text.saveIt}</Button>
    </Form>
  );
}

/** Without a permission in the package.json. */
export function AdminSettings() {
  return <p>{useWords(words).onlyAdmins}</p>;
}
