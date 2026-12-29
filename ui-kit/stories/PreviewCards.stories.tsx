import { FileIcon, TrashIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { Glyph, IconButton, PreviewCards } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Things that people choose by how they look, such as the template of a new email.
 *
 * - The preview fills the top of the card. It can be a picture, a drawing or a page in a frame.
 * - Nothing in a preview can be used, and a screen reader skips it. So the title has to be enough.
 * - Give each group a title when there is more than one.
 * - With many choices, put this in a part of the screen that scrolls, and load a preview only when
 *   it comes into view.
 * - For choices that need a sentence and no preview, use `ChoiceCards`.
 *
 * **With the keyboard and a screen reader**
 *
 * - Tab goes to the chosen card and the arrow keys choose another, also in the next group.
 * - The button on a card has its own place in the order. Its label names the card.
 */
const meta = preview.meta({
  title: 'Fields/PreviewCards',
  component: PreviewCards,
});

const drawing = (color: string) => (
  <span className="flex h-full w-2/3 flex-col gap-2 bg-white p-4">
    <span className="h-3 w-3/4 rounded-full" style={{ background: color }} />
    <span className="h-1.5 rounded-full bg-neutral-400" />
    <span className="h-1.5 w-5/6 rounded-full bg-neutral-400" />
  </span>
);

export const Examples = meta.story(function Example() {
  const [start, setStart] = useState('empty');
  return (
    <PreviewCards
      label="Start with"
      value={start}
      onChange={setStart}
      groups={[
        {
          options: [
            { value: 'empty', title: 'Empty', preview: <Glyph icon={FileIcon} size={32} /> },
          ],
        },
        {
          title: 'Saved by people',
          options: [
            {
              value: 'monthly',
              title: 'Monthly news',
              detail: 'Meadow, saved by Lotte Smit',
              preview: drawing('#1f5c45'),
              action: (
                <IconButton icon={TrashIcon} label="Delete Monthly news" onClick={() => {}} />
              ),
            },
          ],
        },
        {
          title: 'Meadow',
          options: [
            { value: 'thanks', title: 'Thank you', preview: drawing('#1f5c45') },
            { value: 'news', title: 'Newsletter', preview: drawing('#7a4e07') },
          ],
        },
      ]}
    />
  );
});
