---
title: Setup
description: Add a step to the setup, or a line to the server check.
sidebar:
  order: 8
---

After installing Vocator, administrators go through the [setup](../install/setup.md). A plugin can add two things to it: a
step, such as one that asks for the key of a booking system, and a line in the server check. The steps of plugins come after
those of Vocator and before the server check, and people can always skip them. A plugin cannot remove, change or move a
step of Vocator.

Use a step only for what your plugin cannot work without. Everything else belongs on its own screen.

## Add a step

List it under `setupSteps` in `package.json`:

```json title="package.json"
"vocator": {
  "id": "booking",
  "title": "Booking",
  "setupSteps": [
    { "key": "connect", "title": "Booking system", "titles": { "nl": "Reserveringen" } }
  ]
}
```

Then say on the server when it is done:

```ts title="src/server.ts"
addSetupStep('connect', {
  done: async ({ db }) =>
    Boolean(await db.selectFrom('bookingKeys').select('id').limit(1).executeTakeFirst()),
});
```

And show it on the screen, by its key:

```tsx title="src/screen.tsx"
import type { SetupSteps } from '@vocator/plugin-kit/screen';

export const setupSteps: SetupSteps = {
  connect: { Step: ConnectStep },
};

function ConnectStep({ onDone }: { onDone: () => void }) {
  const [key, setKey] = useState('');
  async function save() {
    await api('/plugins/booking/key', { method: 'PUT', json: { key } });
    onDone();
  }
  return (
    <Form action={save}>
      <Field label="Key" value={key} onChange={(event) => setKey(event.target.value)} required />
      <Button>Save</Button>
    </Form>
  );
}
```

Vocator shows the title above it, and the button **Skip for now** or **Continue** below it. Call `onDone` after saving, to go
on to the next step.

- **Keep `done` quick.** Vocator asks it each time that an administrator opens the setup. After an error or five seconds, the step
  counts as not done.
- **Keep your screen as well.** The setup closes once someone finishes it, so people need another place to change what they
  filled in. Use the same form for both.
- **Do not send a saved key back to the browser.** Only say whether it is there.

A plugin that you add after the setup is finished does not open it again. Its step is there when an administrator opens the
setup from **Settings → General**.

## Add a line to the server check

```ts title="src/server.ts"
addServerCheck('connection', async ({ db }) => {
  const works = await canConnect(db);
  return {
    fine: works,
    title: 'Booking system',
    titles: { nl: 'Reserveringen' },
    text: works ? 'Connected.' : 'It does not answer. Check the key on the page Booking.',
    texts: {
      nl: works ? 'Verbonden.' : 'Het antwoordt niet. Controleer de sleutel op de pagina Booking.',
    },
  };
});
```

With `fine: false` the line says **Look at this**. It never keeps someone from finishing. Return nothing when there is
nothing to say. After an error or five seconds the line is not there, and the reason is in the log of the server.

The [example plugin](https://github.com/bastolen/vocator/tree/main/examples/hello) has a step and a line.
