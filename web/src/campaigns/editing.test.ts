import { expect, test } from 'vitest';

import type { CampaignStep } from '../../../server/src/campaign-content.ts';
import { sure } from '../sure.ts';
import {
  again,
  insert,
  join,
  moveTo,
  placeAcross,
  placeBeside,
  remove,
  targetsOf,
  withPaths,
} from './editing.ts';

const step = (id: string): CampaignStep => ({ id, type: 'wait', settings: {} });
/** Each path has the ids of its steps, and with `>` where it goes on. */
const split = (id: string, ...ways: (CampaignStep | string)[][]): CampaignStep => ({
  ...{ id, type: 'split', settings: {} },
  paths: ways.map((way, n) => {
    const to = way.find((one): one is string => typeof one === 'string' && one.startsWith('>'));
    const steps = way.flatMap((one) =>
      typeof one !== 'string' ? [one] : one.startsWith('>') ? [] : [step(one)],
    );
    return { id: `p${n}`, steps, ...(to && { to: to.slice(1) }) };
  }),
});

/** Everything in one line, such as `a s(b c|d >c)`. */
const say = (steps: CampaignStep[]): string =>
  steps
    .map(({ id, paths }) =>
      paths
        ? `${id}(${paths
            .map(({ steps, to }) => [say(steps), to && `>${to}`].filter(Boolean).join(' '))
            .join('|')})`
        : id,
    )
    .join(' ');

const usual = [step('a'), split('s', ['b', 'c'], ['d'])];

test('a step comes on the first line, on a path or at its end', () => {
  expect(say(insert(usual, { index: 0 }, step('x')))).toBe('x a s(b c|d)');
  expect(say(insert(usual, { row: 's', column: 0, index: 1 }, step('x')))).toBe('a s(b x c|d)');
  expect(say(insert(usual, { row: 's', column: 1, index: 1 }, step('x')))).toBe('a s(b c|d x)');
  // Nothing comes after a split.
  expect(insert(usual, { index: 2 }, step('x'))).toBe(usual);
});

test('what comes after a new split goes on on its first path', () => {
  expect(say(insert(usual, { index: 0 }, split('n', [], [])))).toBe('n(a s(b c|d)|)');
  const joined = [split('s', ['b', 'c'], ['d', '>c'])];
  expect(say(insert(joined, { row: 's', column: 1, index: 0 }, split('n', [], [])))).toBe(
    's(b c|n(d >c|))',
  );
  // A split that has steps on every path has no place for them.
  expect(insert(usual, { index: 0 }, split('n', ['x'], ['y']))).toBe(usual);
});

test('a split goes away with its paths, unless only one of them has steps', () => {
  expect(say(remove(usual, 's'))).toBe('a');
  expect(say(remove([step('a'), split('s', ['b', 'c'], [])], 's'))).toBe('a b c');
});

test('a path that went on at a step that is gone goes on at the next one', () => {
  const steps = [split('s', ['b', 'c'], ['d', '>b'])];
  expect(say(remove(steps, 'b'))).toBe('s(c|d >c)');
  expect(say(remove(remove(steps, 'b'), 'c'))).toBe('s(|d)');
});

test('a step moves to another path, but never onto its own', () => {
  expect(say(moveTo(usual, 'a', { row: 's', column: 1, index: 0 }))).toBe('s(b c|a d)');
  expect(say(moveTo(usual, 'b', { row: 's', column: 0, index: 2 }))).toBe('a s(c b|d)');
  expect(moveTo(usual, 's', { row: 's', column: 1, index: 0 })).toBe(usual);
});

test('a step does not move to where a path would go back to it', () => {
  const steps = [split('s', ['b', 'c'], ['d', '>c'])];
  expect(moveTo(steps, 'c', { row: 's', column: 1, index: 0 })).toBe(steps);
});

test('with the keyboard, a step can come at every place', () => {
  const places = (id: string, by: 1 | -1) => {
    const found = [];
    let steps = usual;
    let place = placeBeside(steps, id, by);
    while (place) {
      steps = moveTo(steps, id, place);
      found.push(say(steps));
      place = placeBeside(steps, id, by);
    }
    return found;
  };
  expect(places('a', 1)).toEqual([
    ...['s(a b c|d)', 's(b a c|d)', 's(b c a|d)', 's(b c|a d)', 's(b c|d a)'],
  ]);
  expect(places('d', -1)).toEqual([
    ...['a s(b c d|)', 'a s(b d c|)', 'a s(d b c|)', 'a d s(b c|)', 'd a s(b c|)'],
  ]);
  expect(say(moveTo(usual, 'c', sure(placeAcross(usual, 'c', 1))))).toBe('a s(b|d c)');
  expect(placeAcross(usual, 'd', 1)).toBeUndefined();
});

test('a path goes on at a step that does not lead back to it', () => {
  const path = { row: 's', column: 1 };
  expect(targetsOf(usual, path).map(({ id }) => id)).toEqual(['b', 'c']);
  const joined = join(usual, path, 'c');
  expect(say(joined)).toBe('a s(b c|d >c)');
  // It can still go to `b`, and the other path not to `d`.
  expect(targetsOf(joined, path).map(({ id }) => id)).toEqual(['b', 'c']);
  expect(targetsOf(joined, { row: 's', column: 0 })).toEqual([]);
  expect(say(join(joined, path))).toBe('a s(b c|d)');
});

test('a copy has ids of its own, and its paths join in the copy', () => {
  let made = 0;
  const steps = split('s', ['b', 'c'], ['d', '>c'], ['>elsewhere']);
  const copy = again(steps, () => `new${made++}`);
  const [one, two, three] = sure(copy.paths);
  expect(sure(two).to).toBe(sure(sure(one).steps[1]).id);
  expect(sure(two).to).not.toBe('c');
  expect(sure(three).to).toBeUndefined();
});

test('a path that is not in the settings any more goes away with its steps', () => {
  const steps = [split('s', ['b'], ['c'], ['d', '>c'])];
  expect(say(withPaths(steps, 's', ['p0', 'p2']))).toBe('s(b|d)');
  expect(say(withPaths(steps, 's', ['p0', 'new', 'p1', 'p2']))).toBe('s(b||c|d >c)');
});

test('a copied split on an email looks at the copy of that email', () => {
  let made = 0;
  const inside: CampaignStep = {
    id: 'in',
    type: 'response',
    settings: { step: 'mail', paths: [] },
  };
  const both = {
    ...split('s', ['x']),
    paths: [{ id: 'p', steps: [{ id: 'mail', type: 'email', settings: {} }, inside] }],
  };
  const [mail, response] = sure(sure(again(both, () => `new${made++}`).paths)[0]).steps;
  expect(sure(response).settings.step).toBe(sure(mail).id);
  // Alone, it still looks at the first one.
  expect(again(inside, () => 'copy').settings.step).toBe('mail');
});
