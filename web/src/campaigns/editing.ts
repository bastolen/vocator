import type { CampaignStepScreenTools } from '@vocator/plugin-kit/screen';

import {
  campaignLimits,
  CampaignStepSchema,
  deepest,
  worksForSpam,
  type CampaignPath,
  type CampaignStep,
} from '../../../server/src/campaign-content.ts';
import {
  allSteps,
  depthOf,
  fitTogether,
  followers,
  reachable,
} from '../../../server/src/campaign-paths.ts';
import type { Place } from '../editor/tree.ts';
import { sure } from '../sure.ts';
import type { StepKind } from './steps.tsx';

export const startId = 'start';

/**
 * The steps as the canvas has them. With a route for suspected spam, the start is a step too, with the
 * normal route and that of spam as its paths. So everything that works on a path also works there.
 */
interface Routes {
  steps: CampaignStep[];
  spam?: CampaignStep[];
}

/** The same steps give the same tree, so someone can see whether anything changed. */
const trees = new WeakMap<CampaignStep[], { spam: CampaignStep[]; tree: CampaignStep[] }>();

export function treeOf({ steps, spam }: Routes): CampaignStep[] {
  if (!spam) {
    return steps;
  }
  const known = trees.get(steps);
  if (known?.spam === spam) {
    return known.tree;
  }
  const paths = [
    { id: 'normal', steps },
    { id: 'spam', steps: spam },
  ];
  const tree = [{ id: startId, type: startId, settings: {}, paths }];
  trees.set(steps, { spam, tree });
  return tree;
}

export const hasRoutes = (tree: CampaignStep[]) => tree[0]?.id === startId;

export function routesOf(tree: CampaignStep[]): Routes {
  if (!hasRoutes(tree)) {
    return { steps: tree };
  }
  const [normal, spam] = sure(sure(tree[0]).paths);
  const routes = { steps: sure(normal).steps, spam: sure(spam).steps };
  if (!sure(normal).to && !sure(spam).to) {
    trees.set(routes.steps, { spam: routes.spam, tree });
  }
  return routes;
}

/** Every step that someone made, so without the start. */
export const stepsIn = (tree: CampaignStep[]) => allSteps(tree).filter(({ id }) => id !== startId);

/** Whether this place is on the route of suspected spam. */
export function isForSpam(tree: CampaignStep[], { row, column }: Omit<Place, 'index'>) {
  if (row === startId) {
    return column === 1;
  }
  return allSteps(routesOf(tree).spam ?? []).some(({ id }) => id === row);
}

/**
 * Everything that changes the order of steps. It knows nothing of the screen. A place without a `row`
 * is on the first line. Otherwise it is on the path with number `column` of the split `row`.
 */

export function newStep(
  { type, title, pluginName, screen }: StepKind,
  tools: CampaignStepScreenTools,
  id: string,
): CampaignStep {
  const settings = structuredClone(sure(screen).start);
  const paths = sure(screen)
    .paths?.(settings, tools)
    .map(({ id }) => ({ id, steps: [] }));
  return {
    ...{ id, type, settings },
    ...(paths && { paths }),
    ...(pluginName && { kind: title, pluginName }),
  };
}

export const isFull = (steps: CampaignStep[]) => stepsIn(steps).length >= campaignLimits.steps;

/** The steps in the same list as this place. */
export function listAt(steps: CampaignStep[], { row, column = 0 }: Omit<Place, 'index'>) {
  if (!row) {
    return steps;
  }
  return allSteps(steps).find(({ id }) => id === row)?.paths?.[column]?.steps;
}

export function placeOf(steps: CampaignStep[], id: string): Place | undefined {
  const index = steps.findIndex((step) => step.id === id);
  if (index >= 0) {
    return { index };
  }
  for (const { id: row, paths = [] } of allSteps(steps)) {
    for (const [column, path] of paths.entries()) {
      const index = path.steps.findIndex((step) => step.id === id);
      if (index >= 0) {
        return { row, column, index };
      }
    }
  }
}

const mapPaths = (
  steps: CampaignStep[],
  change: (path: CampaignPath, row: string, column: number) => CampaignPath,
): CampaignStep[] =>
  steps.map((step) =>
    step.paths
      ? {
          ...step,
          paths: step.paths.map((path, column) => {
            const next = change(path, step.id, column);
            return { ...next, steps: mapPaths(next.steps, change) };
          }),
        }
      : step,
  );

/** Changes one list. `to` is where its path goes on. */
function changeList(
  steps: CampaignStep[],
  { row, column = 0 }: Omit<Place, 'index'>,
  change: (list: CampaignStep[], to?: string) => { list: CampaignStep[]; to?: string },
) {
  if (!row) {
    return change(steps).list;
  }
  return mapPaths(steps, (path, id, at) => {
    if (id !== row || at !== column) {
      return path;
    }
    const { list, to } = change(path.steps, path.to);
    return { id: path.id, steps: list, ...(to && { to }) };
  });
}

/** Without the paths that would go on at a step that is gone. They go on at the one after it. */
function mend(steps: CampaignStep[], before: CampaignStep[]) {
  const ids = new Set(allSteps(steps).map(({ id }) => id));
  const ways = followers(before);
  return mapPaths(steps, ({ to, ...path }) => {
    let next = to;
    while (next && !ids.has(next)) {
      const after: string[] = ways.get(next) ?? [];
      next = after.length === 1 ? after[0] : undefined;
    }
    return { ...path, ...(next && { to: next }) };
  });
}

export function fits(tree: CampaignStep[]) {
  const { steps, spam = [] } = routesOf(tree);
  return (
    stepsIn(tree).length <= campaignLimits.steps &&
    // The routes never come together, because suspected spam has no contact.
    [steps, spam].every((route) => depthOf(route) <= deepest && fitTogether(route)) &&
    allSteps(spam).every(worksForSpam)
  );
}

/**
 * Nothing comes after a split in the same list. So what was there goes to its first path without
 * steps. Without such a path, the split does not fit here. Then nothing changes.
 */
export function insert(steps: CampaignStep[], place: Place, step: CampaignStep) {
  let fitted = true;
  const next = changeList(steps, place, (list, to) => {
    const before = list.slice(0, place.index);
    const rest = list.slice(place.index);
    if (before.at(-1)?.paths) {
      fitted = false;
    }
    if (!step.paths || (!rest.length && !to)) {
      return { list: [...before, step, ...rest], to };
    }
    const free = step.paths.findIndex(({ steps, to }) => !steps.length && !to);
    const first = step.paths[free];
    if (!first) {
      fitted = false;
      return { list, to };
    }
    const path = { ...first, steps: rest, ...(to && { to }) };
    return { list: [...before, { ...step, paths: step.paths.with(free, path) }] };
  });
  return fitted && fits(next) ? next : steps;
}

/** A split takes its paths along. When only one of them has steps, those stay. */
export function remove(steps: CampaignStep[], id: string) {
  const place = placeOf(steps, id);
  if (!place) {
    return steps;
  }
  const next = changeList(steps, place, (list, to) => {
    const used = sure(list[place.index]).paths?.filter(({ steps, to }) => steps.length || to) ?? [];
    const [stays] = used.length === 1 ? used : [];
    return {
      list: list.toSpliced(place.index, 1, ...(stays?.steps ?? [])),
      to: stays ? stays.to : to,
    };
  });
  const mended = mend(next, steps);
  return fits(mended) ? mended : mapPaths(next, ({ to: _, ...path }) => path);
}

/** `place` is between the steps as they are now. */
export function moveTo(steps: CampaignStep[], id: string, place: Place) {
  const from = placeOf(steps, id);
  const list = listAt(steps, place);
  if (!from || !list || place.index < 0 || place.index > list.length) {
    return steps;
  }
  const isSame = from.row === place.row && from.column === place.column;
  if (isSame && (place.index === from.index || place.index === from.index + 1)) {
    return steps;
  }
  const step = sure(sure(listAt(steps, from))[from.index]);
  // Not on one of its own paths.
  if (allSteps([step]).some(({ id }) => id === place.row)) {
    return steps;
  }
  const without = changeList(steps, from, (list, to) => ({
    ...{ list: list.toSpliced(from.index, 1), to },
  }));
  const index = isSame && place.index > from.index ? place.index - 1 : place.index;
  const next = insert(without, { ...place, index }, step);
  return next === without ? steps : next;
}

/** The end of this list, or of the last path when it ends with a split. */
function endOf(steps: CampaignStep[], at: Omit<Place, 'index'>): Place {
  const list = sure(listAt(steps, at));
  const last = list.at(-1);
  return last?.paths
    ? endOf(steps, { row: last.id, column: last.paths.length - 1 })
    : { ...at, index: list.length };
}

/** The place before or after a step, in the order of the list. It goes from one path to the next. */
export function placeBeside(steps: CampaignStep[], id: string, by: 1 | -1): Place | undefined {
  const { index, row, column } = sure(placeOf(steps, id));
  const at = row === undefined ? {} : { row, column };
  const list = sure(listAt(steps, at));
  if (by < 0) {
    if (index > 0) {
      return { ...at, index: index - 1 };
    }
    // Nothing comes before the start.
    if (row === undefined || (row === startId && !column)) {
      return;
    }
    return column ? endOf(steps, { row, column: column - 1 }) : placeOf(steps, row);
  }
  const next = list[index + 1];
  if (next) {
    return next.paths ? { row: next.id, column: 0, index: 0 } : { ...at, index: index + 2 };
  }
  // After the last one, on the next path of the closest split that has one.
  for (let way: Place | undefined = { ...at, index }; way?.row; way = placeOf(steps, way.row)) {
    const { paths } = sure(allSteps(steps).find(({ id }) => id === sure(way).row));
    if (sure(way.column) + 1 < sure(paths).length) {
      return { row: way.row, column: sure(way.column) + 1, index: 0 };
    }
  }
}

/** The same place on the path above or below it. */
export function placeAcross(steps: CampaignStep[], id: string, by: 1 | -1): Place | undefined {
  const { index, row, column = 0 } = sure(placeOf(steps, id));
  const list = row && listAt(steps, { row, column: column + by });
  if (!list) {
    return;
  }
  const most = list.at(-1)?.paths ? list.length - 1 : list.length;
  return { row, column: column + by, index: Math.min(index, most) };
}

/** The steps where a path can go on: those that do not lead back to it. */
export function targetsOf(steps: CampaignStep[], { row, column }: Omit<Place, 'index'>) {
  if (row === startId) {
    return [];
  }
  const { steps: normal, spam = [] } = routesOf(steps);
  const route = allSteps(isForSpam(steps, { row, column }) ? spam : normal);
  const list = sure(listAt(steps, { row, column }));
  const end = list.at(-1)?.id ?? row;
  const ways = followers(steps);
  // Where it goes now does not count, so someone can choose that again.
  const own = allSteps(steps).find(({ id }) => id === row)?.paths?.[sure(column)]?.to;
  const free = own ? followers(join(steps, { row, column })) : ways;
  return route.filter(
    ({ id }) =>
      id !== end && !(end && reachable(id, free).has(end)) && !list.some((one) => one.id === id),
  );
}

/** The steps with an email that can come before this one. */
export function emailsBefore(steps: CampaignStep[], id: string) {
  const ways = followers(steps);
  return allSteps(steps).filter(
    (step) => step.type === 'email' && reachable(step.id, ways).has(id),
  );
}

/** Lets a path go on at a step of another one, or end there. */
export const join = (steps: CampaignStep[], place: Omit<Place, 'index'>, to?: string) =>
  changeList(steps, place, (list) => ({ list, to }));

/** After a change of the settings: the paths that are there now. Steps on a path that is gone go too. */
export function withPaths(steps: CampaignStep[], id: string, wanted: string[]) {
  const change = (list: CampaignStep[]): CampaignStep[] =>
    list.map((step) => {
      const paths = step.paths?.map((path) => ({ ...path, steps: change(path.steps) }));
      if (step.id !== id) {
        return paths ? { ...step, paths } : step;
      }
      return {
        ...step,
        paths: wanted.map((id) => paths?.find((path) => path.id === id) ?? { id, steps: [] }),
      };
    });
  return mend(change(steps), steps);
}

export const changeStep = (
  steps: CampaignStep[],
  id: string,
  change: Partial<CampaignStep>,
): CampaignStep[] =>
  steps.map((step) => {
    if (step.id === id) {
      return { ...step, ...change };
    }
    if (!step.paths) {
      return step;
    }
    const paths = step.paths.map((path) => ({
      ...path,
      steps: changeStep(path.steps, id, change),
    }));
    return { ...step, paths };
  });

/** The same step again, with everything on its paths. All of it gets ids of its own. */
export function again(step: CampaignStep, newId: () => string): CampaignStep {
  const ids = new Map(allSteps([step]).map(({ id }) => [id, newId()]));
  const copy = (step: CampaignStep): CampaignStep => ({
    ...structuredClone(step),
    id: sure(ids.get(step.id)),
    // It looks at the copy of its email, when that is copied too.
    ...(ids.has(step.settings.step as string) && {
      settings: {
        ...structuredClone(step.settings),
        step: sure(ids.get(step.settings.step as string)),
      },
    }),
    ...(step.paths && {
      paths: step.paths.map(({ id, steps, to }) => {
        // It only goes on at a step that is copied too.
        const next = to && ids.get(to);
        return { id, steps: steps.map(copy), ...(next && { to: next }) };
      }),
    }),
  });
  return copy(step);
}

const place = 'vocator-campaign-step';

/** Keeps a step in the browser, so someone can paste it in another campaign or another tab. */
export function keepStep(step: CampaignStep) {
  try {
    localStorage.setItem(place, JSON.stringify(step));
    return true;
  } catch {
    return false;
  }
}

export function keptStep(): CampaignStep | undefined {
  try {
    return CampaignStepSchema.safeParse(JSON.parse(localStorage.getItem(place) ?? '')).data;
  } catch {
    return undefined;
  }
}
