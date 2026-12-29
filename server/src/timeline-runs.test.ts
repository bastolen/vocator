import { expect, test } from 'vitest';

import { runsOf } from './timeline-runs.ts';

const move = (segmentId: string, seconds: number, more: object = {}) => ({
  at: new Date(1_000_000 - seconds * 1000).toISOString(),
  ...{ kind: 'segment.joined', userName: null as string | null },
  details: { segmentId, cause: 'rules' },
  ...more,
});
const sizes = (events: ReturnType<typeof move>[]) => runsOf(events).map((run) => run.length);

test('puts segments together that someone joined or left right after each other', () => {
  expect(sizes([move('a', 0), move('b', 20, { kind: 'segment.left' }), move('c', 70)])).toEqual([
    3,
  ]);
});

test.each([
  ['more than a minute lies between', [move('a', 0), move('b', 61)]],
  [
    'someone else did it',
    [move('a', 0, { userName: 'Lotte' }), move('b', 1, { userName: 'Noor' })],
  ],
  ['the cause is another one', [move('a', 0), move('b', 1, { details: { cause: 'user' } })]],
  ['it is the same segment', [move('a', 0, { kind: 'segment.left' }), move('a', 1)]],
  ['it is something else', [move('a', 0, { kind: 'note' }), move('b', 1, { kind: 'note' })]],
])('keeps them apart when %s', (_name, events) => {
  expect(sizes(events)).toEqual([1, 1]);
});
