import type { CampaignField, CampaignStart, EventType } from './campaign-content.ts';
import { kindOfGiven } from './campaign-plugin-starts.ts';
import type { Subject } from './rules.ts';

/** A value that another system sends. The editor in the browser uses this file too. */
export interface EventField extends CampaignField {
  type: EventType;
}
export interface EventName {
  name: string;
  type: EventType;
}

/** What there is to use in the steps. What someone chose wins from what Vocator learned. */
export function eventFieldsOf(learned: EventName[], start: CampaignStart): EventField[] {
  if (start.type !== 'event') {
    return [];
  }
  const types = new Map([...learned, ...(start.types ?? [])].map(({ name, type }) => [name, type]));
  return [...types]
    .toSorted(([one], [other]) => one.localeCompare(other, 'en', { numeric: true }))
    .map(([name, type]) => ({ id: `event:${name}`, title: name, type }));
}

/** What the rules of a split can be about. */
export const eventSubjects = (fields: EventField[]): Subject[] =>
  fields.map(({ id, title, type }) => ({
    ...{ on: id, kind: kindOfGiven(type), title, titles: {} },
    ...{ options: [], sensitive: false, comparable: true },
  }));
