import { Button, Columns, Divider, Figure, Section, Stack, Surface } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * A part of a screen with its own heading.
 *
 * - Space separates sections. Add a `Divider` only when space is not enough.
 * - `Stack` puts things under each other, `Row` next to each other, and `Columns` in equal columns that fold on a phone.
 * - Use their `gap` instead of your own margins: `small` is 8px, `normal` 16px, `large` 32px.
 * - `Surface on="wine"` puts a part of a white screen on wine. Everything inside adapts by itself.
 */
const meta = preview.meta({
  title: 'Layout/Section',
  component: Section,
});

export const Playground = meta.story({
  args: {
    title: 'Sending',
    intro: 'How your emails go out.',
    children: 'What belongs to it goes here.',
  },
});

export const Examples = meta.story(function Example() {
  return (
    <Stack gap="large">
      <Section
        title="This month"
        intro="Compared with November."
        actions={
          <Button kind="second" size="small">
            See all
          </Button>
        }
      >
        <Columns min={160}>
          <Figure value="412" label="bookings" />
          <Figure value="1,204" label="people reached" />
          <Figure value="38%" label="came back" />
        </Columns>
      </Section>
      <Divider />
      <Surface on="wine">Something that is happening now.</Surface>
    </Stack>
  );
});
