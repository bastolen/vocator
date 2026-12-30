import { expect, fn, screen, waitFor } from 'storybook/test';

import { Button, Row, Stack, Toast, toast } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Short news about something that just happened, at the bottom left. Call `toast()` from anywhere.
 *
 * - Say what happened, with the number or the name: "2,310 contacts added".
 * - It goes away after 5 seconds, or 10 when there is something to undo.
 *   The bar at the bottom shows how long.
 * - `wait` and `failed` stay until someone closes them.
 * - For long work, start with `busy` and `update` it when it is done.
 * - At most three show at once. Vocator places them, so a plugin only calls `toast()`.
 * - When something stays true, such as a missing reply address, use a `Notice` on the screen.
 *
 * **With the keyboard and a screen reader**
 *
 * - It is read aloud, without moving the keyboard.
 * - The time stands still while someone points at it, is in it with the keyboard, or is in another tab.
 * - Undo is never only in a toast: people can still go back after it is gone.
 * - Never put something in a toast that people cannot do anywhere else.
 */
const meta = preview.meta({
  title: 'Feedback/Toast',
  component: Toast,
});

export const Playground = meta.story({
  args: { title: 'Segment saved', onClose: fn() },
});

export const Examples = meta.story(function Example() {
  const nothing = () => {};
  return (
    <Stack gap="small">
      <Toast title="Segment saved" onClose={nothing} />
      <Toast
        title="3 people removed"
        action={{ label: 'Undo', onClick: nothing }}
        onClose={nothing}
      />
      <Toast
        kind="failed"
        title="Not sent"
        detail="The reply address is missing."
        action={{ label: 'Add address', onClick: nothing }}
        onClose={nothing}
      />
      <Toast
        kind="busy"
        title="Adding contacts"
        detail="1,480 of 2,310"
        progress={0.64}
        onClose={nothing}
      />
      <Row>
        <Button kind="second" onClick={() => toast({ title: 'Draft saved' })}>
          Show one
        </Button>
      </Row>
    </Stack>
  );
});

export const UpdatesTheNews = Examples.extend({
  tags: ['!autodocs'],
  play: async () => {
    // It fades in, which can take a while on a busy computer.
    const slow = { timeout: 5000 };
    const news = toast({ kind: 'busy', title: 'Copying 12 contacts' });
    await waitFor(() => expect(screen.getByText('Copying 12 contacts')).toBeVisible(), slow);
    news.update({ kind: 'done', title: '12 contacts copied' });
    await waitFor(() => expect(screen.getByText('12 contacts copied')).toBeVisible(), slow);
    await expect(screen.queryByText('Copying 12 contacts')).toBeNull();
    news.close();
    await waitFor(() => expect(screen.queryByText('12 contacts copied')).toBeNull(), slow);
  },
});
