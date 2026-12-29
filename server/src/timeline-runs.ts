import { sure } from './sure.ts';

/** What is needed of an event to know what belongs together. */
interface Move {
  at: string | Date;
  kind: string;
  userName: string | null;
  details: { segmentId?: string; cause?: string; import?: { name: string }; app?: { id: string } };
}

const minute = 60_000;
const isMove = ({ kind }: Move) => kind.startsWith('segment.');
const reasonOf = ({ userName, details }: Move) =>
  JSON.stringify([details.cause, details.import?.name, details.app?.id, userName]);

/**
 * Puts what belongs together in one list: the segments that someone joined or left right after each
 * other, for the same reason. Everything else is alone. Also for the screens.
 */
export function runsOf<Event extends Move>(events: Event[]) {
  const runs: Event[][] = [];
  for (const event of events) {
    const run = runs.at(-1);
    const before = run?.at(-1);
    const continues =
      before &&
      isMove(before) &&
      isMove(event) &&
      reasonOf(before) === reasonOf(event) &&
      new Date(before.at).getTime() - new Date(event.at).getTime() <= minute &&
      // Someone who joins and leaves the same segment did two things.
      !sure(run).some(({ details }) => details.segmentId === event.details.segmentId);
    if (continues) {
      sure(run).push(event);
    } else {
      runs.push([event]);
    }
  }
  return runs;
}
