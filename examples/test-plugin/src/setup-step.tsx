import { api, type SetupSteps } from '@vocator/plugin-kit/screen';
import { Button, Form, useWords } from '@vocator/ui-kit';

import { words } from './words.ts';

function TryStep({ onDone }: { onDone(): void }) {
  const text = useWords(words);
  async function finish() {
    await api('/plugins/test-plugin/setup', { method: 'POST' });
    onDone();
  }
  return (
    <Form action={finish}>
      <p>{text.step}</p>
      <Button>{text.finish}</Button>
    </Form>
  );
}

export const setupSteps: SetupSteps = { try: { Step: TryStep } };
