import { Stack, TextLink } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * A link inside a sentence, or the name of something you can open.
 *
 * - Let the words say where it goes. Never write "click here".
 * - Use `alone` for a link that does not stand in a sentence. Then the line only shows when you point at it.
 * - Use it for places inside Vocator. Give it `target="_blank"` for another website, and name that site.
 */
const meta = preview.meta({
  title: 'Actions/TextLink',
  component: TextLink,
});

export const Playground = meta.story({
  args: { to: '/segments/3', children: 'Took a course before' },
});

export const Examples = meta.story(function Example() {
  return (
    <Stack>
      <p>
        This email goes to everyone in <TextLink to="/segments/3">Took a course before</TextLink>.
      </p>
      <p>
        <TextLink alone to="/auth/forgot-password">
          Forgot it?
        </TextLink>
      </p>
    </Stack>
  );
});
