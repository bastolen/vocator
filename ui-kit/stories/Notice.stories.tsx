import { Button, Notice, Stack } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Tells something that stays true until someone does something about it.
 *
 * - Say what is going on first, then what to do. Add one small button that does it.
 * - Put it above the thing it is about, not at the top of every screen.
 * - Use `stacked` in a narrow place, such as above a form.
 * - Use one per screen. If there are more, show the most urgent one.
 */
const meta = preview.meta({
  title: 'Feedback/Notice',
  component: Notice,
});

export const Playground = meta.story({
  args: { title: 'Try it first.', children: 'A test goes only to you.' },
});

export const Examples = meta.story(function Example() {
  return (
    <Stack gap="small">
      <Notice title="Try it first.">A test goes only to you.</Notice>
      <Notice tone="good" title="Your domain works.">
        Emails are signed with ateliernoord.nl.
      </Notice>
      <Notice
        tone="wait"
        title="No reply address yet."
        action={
          <Button kind="second" size="small">
            Add address
          </Button>
        }
      >
        Without it, emails cannot go out.
      </Notice>
      <Notice tone="bad" title="The calendar does not answer.">
        New bookings are not coming in since 09:42.
      </Notice>
      <Notice stacked tone="bad" title="This email and password do not match.">
        Check both and try again.
      </Notice>
    </Stack>
  );
});
