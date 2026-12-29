import { PaperPlaneTiltIcon, PlusIcon } from '@phosphor-icons/react';

import { Button, Row, Stack, Surface } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Starts something. The label says what happens, such as "Send invitation", never "OK" or "Submit".
 *
 * - `main` is what someone came to do. Use one per screen, on the far right of its row.
 * - `second` is another good choice. `quiet` is for the way out, such as "Cancel".
 * - `danger` is only for the last step of deleting, inside a `DeleteDialog`.
 * - Give a button an icon only when it adds something: a plus for new, a paper plane for sending.
 * - Set `busy` while the work runs. Keep the button in its place and change the label to what is going on.
 * - When a button is off, say why with a `Tip` around it.
 * - Inside a `Form`, a button submits by itself. Anywhere else, give it `type="button"` or an `onClick`.
 * - `to` turns it into a link to another screen.
 */
const meta = preview.meta({
  title: 'Actions/Button',
  component: Button,
});

export const Playground = meta.story({
  args: { children: 'New campaign' },
});

export const Examples = meta.story(function Example() {
  return (
    <Stack>
      <Row>
        <Button icon={PlusIcon}>New campaign</Button>
        <Button kind="second">Send a test</Button>
        <Button kind="quiet">Cancel</Button>
        <Button kind="danger">Delete segment</Button>
      </Row>
      <Row>
        <Button size="large">Sign in</Button>
        <Button busy>Sending</Button>
        <Button disabled>Go live</Button>
        <Button kind="second" size="small">
          Edit
        </Button>
      </Row>
      <Surface on="wine">
        <Row>
          <Button icon={PaperPlaneTiltIcon}>Go live</Button>
          <Button kind="second">Pause</Button>
          <Button kind="quiet">Cancel</Button>
        </Row>
      </Surface>
    </Stack>
  );
});
