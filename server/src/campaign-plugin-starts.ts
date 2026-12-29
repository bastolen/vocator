import type { CampaignField } from './campaign-content.ts';
import type { FieldType, FieldValue } from './field-types.ts';
import type { PluginCampaignStart } from './plugins.ts';
import type { Kind, Subject } from './rules.ts';

type Titles = Record<string, string>;

/** A field that comes with the start of a plugin, such as `start:total`. */
export interface GivenField extends CampaignField {
  titles: Titles;
  type: FieldType;
}

/** A way to start a campaign that a plugin adds. */
export interface PluginStart {
  /** Such as `shop:ordered`. */
  id: string;
  title: string;
  titles: Titles;
  plugin: { title: string; titles: Titles };
  fields: GivenField[];
}

/** What came with the start of a plugin. It is a copy, so an update of the plugin changes nothing. */
export interface Given {
  start: string;
  title: string;
  titles: Titles;
  values: Record<string, FieldValue>;
  types: Record<string, FieldType>;
}

/** By their id. Plugins start later, and add theirs then. */
export type PluginStarts = Map<string, PluginStart>;

export const toPluginStart = (
  plugin: { id: string; title: string; titles: Titles },
  { key, title, titles, fields }: PluginCampaignStart,
): PluginStart => ({
  ...{ id: `${plugin.id}:${key}`, title, titles },
  plugin: { title: plugin.title, titles: plugin.titles },
  fields: fields.map(({ name, ...field }) => ({ id: `start:${name}`, ...field })),
});

const kinds: Partial<Record<FieldType, Kind>> = {
  ...{ number: 'number', date: 'date', 'date-time': 'date', 'yes-no': 'yes-no' },
};
export const kindOfGiven = (type: FieldType): Kind => kinds[type] ?? 'text';

/** What the rules of a split can be about, in the group of this start. */
export const givenSubjects = ({ title, titles, fields }: PluginStart): Subject[] =>
  fields.map((field) => ({
    ...{ on: field.id, kind: kindOfGiven(field.type), title: field.title, titles: field.titles },
    ...{ options: [], sensitive: false, comparable: true, plugin: { title, titles } },
  }));

/** Checks what a plugin gives, so a mistake shows in the plugin and not days later at a step. */
export function readGiven(
  { id, title, titles, fields }: PluginStart,
  values: Record<string, unknown>,
): Given {
  const types = Object.fromEntries(
    fields.map(({ id, type }) => [id.slice('start:'.length), type] as const),
  );
  const given: Given['values'] = {};
  for (const [name, value] of Object.entries(values)) {
    const type = Object.hasOwn(types, name) ? types[name] : undefined;
    if (!type) {
      throw new Error(`"${name}" is not a field of the start "${id}".`);
    }
    if (value === undefined || value === null || value === '') {
      continue;
    }
    given[name] = readOne(type, value) ?? refuse(name, type);
  }
  return { start: id, title, titles, values: given, types };
}

/** The value that a plugin gave for a field, or nothing when it does not fit the type. */
function readOne(type: FieldType, value: unknown): FieldValue | undefined {
  if (type === 'number') {
    return Number.isFinite(value) ? (value as number) : undefined;
  }
  if (type === 'yes-no') {
    return typeof value === 'boolean' ? value : undefined;
  }
  if (type === 'date-time') {
    const at = value instanceof Date || typeof value === 'string' ? new Date(value) : undefined;
    return at && !Number.isNaN(at.getTime()) ? at.toISOString() : undefined;
  }
  if (typeof value !== 'string') {
    return;
  }
  if (type !== 'date') {
    return value;
  }
  const isDay = /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(value).getTime());
  return isDay ? value : undefined;
}

function refuse(name: string, type: FieldType): never {
  throw new Error(`The value of "${name}" is not of the type "${type}".`);
}
