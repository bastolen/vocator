import type { CampaignStep } from './campaign-content.ts';
import { sure } from './sure.ts';

/**
 * How the steps of a campaign follow each other. A step with `paths`, such as a split, is always the
 * last one of its list, and each of its paths has a list of its own. With `to`, a path goes on at a
 * step of another path. The browser uses the same functions.
 */

/** Every step, also those on paths. The order is that of the list on the screen. */
export const allSteps = (steps: CampaignStep[]): CampaignStep[] =>
  steps.flatMap((step) => [step, ...(step.paths ?? []).flatMap(({ steps }) => allSteps(steps))]);

/** Whether this step deletes the contact for good. */
export const deletesContact = ({ type }: Pick<CampaignStep, 'type'>) => type === 'delete';

/** Whether the run ends at this step. Leaving another campaign does not end this one. */
export const endsHere = ({ type, settings }: Pick<CampaignStep, 'type' | 'settings'>) =>
  deletesContact({ type }) || (type === 'leave' && !settings.other);

/** Where someone goes on after a step. Without a step there, they are at the end of their path. */
export interface Way {
  step: CampaignStep;
  next?: string;
  /** For a step that splits, by the id of the path. */
  paths?: Record<string, string | undefined>;
}

export function waysOf(steps: CampaignStep[]) {
  const ways = new Map<string, Way>();
  function walk(list: CampaignStep[], after?: string) {
    list.forEach((step, index) => {
      const { id, paths } = step;
      ways.set(id, {
        step,
        ...(paths
          ? {
              paths: Object.fromEntries(paths.map(({ id, steps, to }) => [id, steps[0]?.id ?? to])),
            }
          : { next: list[index + 1]?.id ?? after }),
      });
      for (const { steps, to } of paths ?? []) {
        walk(steps, to);
      }
    });
  }
  walk(steps);
  return ways;
}

/** The ids of the steps that can come right after each step. */
export const followers = (steps: CampaignStep[]) =>
  new Map(
    [...waysOf(steps)].map(([id, { step, next, paths }]) => {
      const ways = endsHere(step) ? [] : paths ? Object.values(paths) : [next];
      return [id, ways.filter((id) => id !== undefined)];
    }),
  );

/** Everything that can come after this step, also much later. */
export function reachable(from: string, ways: Map<string, string[]>) {
  const found = new Set<string>();
  const open = [from];
  while (open.length) {
    for (const id of ways.get(sure(open.pop())) ?? []) {
      if (found.has(id)) {
        continue;
      }
      found.add(id);
      open.push(id);
    }
  }
  return found;
}

/** Whether nobody can come back to a step where they were before. */
export function hasNoCircles(steps: CampaignStep[]) {
  const ways = followers(steps);
  const done = new Set<string>();
  const above = new Set<string>();
  function isFine(id: string): boolean {
    if (done.has(id)) {
      return true;
    }
    if (above.has(id)) {
      return false;
    }
    above.add(id);
    const fine = sure(ways.get(id)).every(isFine);
    above.delete(id);
    done.add(id);
    return fine;
  }
  return [...ways.keys()].every(isFine);
}

/** Whether the steps fit together: nothing twice, nothing after a split, and no path to nowhere. */
export function fitTogether(steps: CampaignStep[]) {
  const all = allSteps(steps);
  const ids = new Set(all.map(({ id }) => id));
  const lists = [steps, ...all.flatMap(({ paths = [] }) => paths.map(({ steps }) => steps))];
  const targets = all.flatMap(({ paths = [] }) => paths.flatMap(({ to }) => to ?? []));
  return (
    ids.size === all.length &&
    lists.every((list) => list.slice(0, -1).every(({ paths }) => !paths)) &&
    targets.every((id) => ids.has(id)) &&
    hasNoCircles(steps)
  );
}

/** The small drawing in the list of campaigns. */
export interface Shape {
  next?: Shape[];
}

/** More steps after each other than this do not say more. */
const mostDrawn = 12;

export function shapeOf(steps: CampaignStep[], room = mostDrawn): Shape {
  const [first, ...rest] = steps;
  if (!first || !room) {
    return {};
  }
  const ways = first.paths?.map(({ steps }) => shapeOf(steps, room - 1).next?.[0] ?? {});
  return { next: [ways ? { next: ways } : shapeOf(rest, room - 1)] };
}

/** How many splits come after each other on the longest path. */
export const depthOf = (steps: CampaignStep[]): number =>
  Math.max(
    0,
    ...steps.map(({ paths }) =>
      paths ? 1 + Math.max(0, ...paths.map(({ steps }) => depthOf(steps))) : 0,
    ),
  );
