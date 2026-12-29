import { Columns, Flow, Surface } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

const campaign = {
  people: 1204,
  next: [
    { people: 698, next: [{ people: 212 }, { people: 430, next: [{ people: 96 }] }] },
    { people: 506, next: [{ people: 188 }] },
  ],
};

/**
 * The shape of a campaign. The thicker the line, the more people took it.
 *
 * - Use it wherever a campaign is named: in a list, on a card, in the dialog before going live.
 * - `draft` draws a thin line with open squares, because nobody is in it yet.
 * - People who left make a branch thinner. You do not need to explain that.
 */
const meta = preview.meta({
  title: 'Charts/Flow',
  component: Flow,
});

export const Examples = meta.story(function Example() {
  return (
    <Columns min={280}>
      <Surface on="wine">
        <Flow label="1,204 people started and 212 booked" start={campaign} height={150} />
      </Surface>
      <Surface>
        <Flow draft label="A draft with two paths" start={campaign} height={150} />
      </Surface>
    </Columns>
  );
});
