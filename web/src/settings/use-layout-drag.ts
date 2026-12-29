import type { FieldGroup } from '../../../server/src/contact-field-groups.ts';
import { boxes, countAbove, useDrag } from '../drag.tsx';
import { moveField, moveGroup, stepField, stepGroup } from '../fields/layout.ts';
import { sure } from '../sure.ts';

/** What someone moves: a field by its name, or a group by its id. */
export type Moved = { field: string; group?: undefined } | { group: string; field?: undefined };

function look(list: HTMLElement, groups: FieldGroup[], what: Moved, _x: number, y: number) {
  const all = boxes(list, 'group');
  if (what.group !== undefined) {
    const others = all.filter(({ id }) => id !== what.group);
    const index = countAbove(others, y);
    const { left, width } = list.getBoundingClientRect();
    const next = others[index]?.box.top;
    const top = next === undefined ? sure(others.at(-1)).box.bottom + 12 : next - 12;
    return { next: moveGroup(groups, what.group, index), line: { left, width, top } };
  }
  // Between two groups is the end of the one above.
  const over = all.findLast(({ box }) => box.top <= y) ?? sure(all[0]);
  const others = boxes(over.element, 'field').filter(({ id }) => id !== what.field);
  const index = countAbove(others, y);
  const { left, width } = over.box;
  const inside = sure(over.element.querySelector('[data-inside]')).getBoundingClientRect();
  const top = others[index]?.box.top ?? others.at(-1)?.box.bottom ?? inside.top + 4;
  return {
    next: moveField(groups, what.field, over.id, index),
    line: { left: left + 16, width: width - 32, top },
  };
}

const steps: Record<string, -1 | 1> = { ArrowUp: -1, ArrowDown: 1 };

function step(groups: FieldGroup[], what: Moved, key: string) {
  const by = steps[key];
  if (!by) {
    return;
  }
  return what.field !== undefined
    ? stepField(groups, what.field, by)
    : stepGroup(groups, what.group, by);
}

const keyOf = (what: Moved) => what.field ?? what.group;

/** Moves fields and groups. */
export const useLayoutDrag = ({
  groups: layout,
  ...options
}: Pick<Parameters<typeof useDrag<Moved, FieldGroup[]>>[0], 'onPreview' | 'onSave' | 'onPicked'> & {
  groups: FieldGroup[];
}) => useDrag({ ...{ layout, keyOf, look, step }, ...options });
