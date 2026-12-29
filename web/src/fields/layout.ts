import type { FieldGroup } from '../../../server/src/contact-field-groups.ts';
import { sure } from '../sure.ts';

/** Which group has a field, and at what place in it. */
export function placeOf(groups: FieldGroup[], name: string) {
  const group = groups.findIndex(({ fields }) => fields.includes(name));
  return { group, index: groups[group]?.fields.indexOf(name) ?? -1 };
}

/** `index` is the place between the other fields of that group. */
export const moveField = (groups: FieldGroup[], name: string, to: string, index: number) =>
  groups.map((group) => {
    const fields = group.fields.filter((other) => other !== name);
    return { ...group, fields: group.id === to ? fields.toSpliced(index, 0, name) : fields };
  });

/** One place up or down. From the edge of a group it goes on in the next one. */
export function stepField(groups: FieldGroup[], name: string, step: -1 | 1) {
  const { group, index } = placeOf(groups, name);
  const here = sure(groups[group]);
  const next = index + step;
  if (next >= 0 && next < here.fields.length) {
    return moveField(groups, name, here.id, next);
  }
  const other = groups[group + step];
  if (!other) {
    return groups;
  }
  return moveField(groups, name, other.id, step > 0 ? 0 : other.fields.length);
}

/** `index` is the place between the other groups. */
export function moveGroup(groups: FieldGroup[], id: string, index: number) {
  const group = sure(groups.find((group) => group.id === id));
  return groups.filter((other) => other !== group).toSpliced(index, 0, group);
}

export function stepGroup(groups: FieldGroup[], id: string, step: -1 | 1) {
  const next = groups.findIndex((group) => group.id === id) + step;
  return next < 0 || next >= groups.length ? groups : moveGroup(groups, id, next);
}
