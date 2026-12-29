import type { Block } from '../email-content.ts';
import { pick, random, unique } from './tool.ts';

export const subjects = [
  ...['New ceramics courses', 'Your spring programme', 'Open day at the studio', 'Last places'],
  ...['Life drawing on Monday', 'What our students made', 'Summer school', 'Thank you for coming'],
];
const sentences = [
  'The wheels are clean and the kilns are warm again.',
  'Beginners and people with years of experience work next to each other.',
  'There are twelve places in every group, so sign up on time.',
  'Bring an apron, and we take care of the clay.',
  'Teachers show their own work on the first evening.',
];

/** A few blocks with a heading, some text and a button. */
export function makeBlocks(title: string): Block[] {
  const plain = (text: string) => [{ type: 'text' as const, text }];
  const text = (): Block => ({
    ...{ id: unique(), type: 'text' },
    lines: Array.from({ length: 1 + random(3) }, () => ({ text: plain(pick(sentences)) })),
  });
  return [
    { id: unique(), type: 'heading', level: 1, text: plain(title) },
    ...Array.from({ length: 1 + random(4) }, text),
    { id: unique(), type: 'button', text: plain('Read more'), link: 'https://example.com' },
  ];
}
