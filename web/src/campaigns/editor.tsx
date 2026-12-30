import { ArrowBendUpRightIcon, ClipboardIcon } from '@phosphor-icons/react';
import {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { flushSync } from 'react-dom';

import {
  Button,
  cx,
  Glyph,
  Menu,
  StepCard,
  StepChoice,
  StepPlus,
  StepTile,
  toast,
  useLanguage,
  useWords,
  type Icon,
  type MenuItem,
} from '@vocator/ui-kit';

import {
  campaignLimits,
  type CampaignContent,
  type CampaignProblem,
  type CampaignStart,
  type CampaignStep,
  type UntilSettings,
  worksForSpam,
} from '../../../server/src/campaign-content.ts';
import { allSteps, deletesContact, endsHere } from '../../../server/src/campaign-paths.ts';
import type { CampaignResults } from '../../../server/src/campaign-results.ts';
import type { CampaignChoices } from '../../../server/src/campaigns.ts';
import type { RuleGroup } from '../../../server/src/rules.ts';
import { stepOf, useHistory } from '../editor/history.ts';
import { DragShown } from '../editor/parts.tsx';
import type { Node, Place } from '../editor/tree.ts';
import { newId } from '../emails/draft.ts';
import { useDrag } from '../emails/use-drag.ts';
import { sure } from '../sure.ts';
import { useNewest } from '../use-newest.ts';
import { usePhone } from '../use-phone.ts';
import { useRoom } from '../use-room.ts';
import { actionWords } from './action-words.ts';
import { CampaignContext, useCampaign } from './context.ts';
import {
  again,
  emailsBefore,
  changeStep,
  fits,
  hasRoutes,
  insert,
  isForSpam,
  isFull,
  join,
  keepStep,
  keptStep,
  listAt,
  moveTo,
  newStep,
  placeAcross,
  placeBeside,
  placeOf,
  remove as without,
  routesOf,
  startId,
  stepsIn,
  targetsOf,
  treeOf,
  withPaths,
} from './editing.ts';
import { JoinDialog } from './join-dialog.tsx';
import { lookAlong, placeKey } from './look-along.ts';
import { flowFill, PathLines, type Way } from './path-lines.tsx';
import { resultWords } from './results-words.ts';
import { useSayResult } from './results.tsx';
import { useStartLook } from './start-choice.tsx';
import { StartPanel, StepPanel } from './step-panel.tsx';
import { describe, pathTitles, useStepKinds, type StepKind } from './steps.tsx';
import { sayWhen } from './timing.ts';
import { useSay } from './use-say.ts';
import { sayLimit } from './wait-steps.ts';
import { campaignWords } from './words.ts';

export type View = 'canvas' | 'list';
/** What Undo can change. */
interface Made {
  start: CampaignStart;
  stay?: true;
  exits?: RuleGroup;
  blocks: CampaignStep[];
}

export interface EditorHandle {
  /** Goes to the step with this id, to the start or to the place for a new step. */
  go: (at: string) => void;
  undo: () => void;
  redo: () => void;
}

interface Props {
  content: CampaignContent;
  onChange: (content: CampaignContent) => void;
  /** Without this, someone only looks. */
  mayEdit: boolean;
  view: View;
  /** What someone has to see now. */
  problems: CampaignProblem[];
  choices: CampaignChoices;
  handle: RefObject<EditorHandle | null>;
  /** Whether Undo and Redo can do something. */
  onSteps: (can: { undo: boolean; redo: boolean }) => void;
  /** Below the canvas, when there are no steps to add. */
  foot?: ReactNode;
  /** What came of it, for a version that was live. */
  results?: CampaignResults;
  /** The step that is open at first. */
  openAt?: string;
  /** What comes above the settings of a step then. */
  about?: (step: CampaignStep) => ReactNode;
}

/** One line in the canvas or the list: the start, or a step. */
interface Shown {
  id: string;
  icon: Icon;
  kind: string;
  title: string;
  when?: string;
  tile?: boolean;
  problem?: string;
  /** What someone has to know about it, also when nothing is wrong. */
  warning?: string;
  /** What came of it, such as "58% opened". */
  result?: string;
  /** How many people wait there now. */
  waiting?: number;
}

const isolate = (name: string) => `\u2068${name}\u2069`;
const endKey = (row: string, column: number) => `${row}-${column}`;
const elementOf = (id: string) => document.querySelector<HTMLElement>(`[data-step="${id}"]`);

/**
 * The editor of the steps: a canvas on a wide screen, a list on a phone, and the settings beside
 * it.
 */
export function CampaignEditor({
  content,
  onChange,
  mayEdit,
  view,
  problems,
  choices,
  handle,
  onSteps,
  foot,
  results,
  openAt,
  about,
}: Props) {
  const text = useWords(campaignWords);
  const { number, language, locale } = useLanguage();
  const campaign = useCampaign();
  const { tools } = campaign;
  const phone = usePhone();
  const kinds = useStepKinds();
  const say = useSay();
  const sayResult = useSayResult(results);
  const resultText = useWords(resultWords);
  const actions = useWords(actionWords);
  const [selected, setSelected] = useState(openAt);
  /** The step that Tab goes to. The arrow keys go to the others. */
  const [focused, setFocused] = useState(openAt ?? startId);
  const [news, setNews] = useState('');
  /** The path for which someone chooses where it goes on. */
  const [joining, setJoining] = useState<{ row: string; column: number }>();
  const scroller = useRef<HTMLDivElement>(null);
  const { start, stay, exits } = content;
  const steps = treeOf(content);
  const history = useHistory<CampaignStep, Made>(
    { start, stay, exits, blocks: steps },
    ({ start, stay, exits, blocks }) =>
      onChange({ format: 1, start, stay, exits, ...routesOf(blocks) }),
  );
  const { canUndo, canRedo } = history;
  const tell = useNewest(onSteps);
  useEffect(() => tell.current({ undo: canUndo, redo: canRedo }), [canUndo, canRedo, tell]);

  const describeStep = (step: CampaignStep) => describe(step, kinds, tools, text.chooseEmail);
  const nameOf = (step: CampaignStep) => isolate(describeStep(step).title);
  const problemsOf = (id: string) => problems.filter(({ at }) => at === id).map(say);
  const look = useStartLook(start, choices);
  const every = stepsIn(steps);
  const isSplit = hasRoutes(steps);
  /** Where the normal route begins. */
  const main = isSplit ? { row: startId, column: 0 } : {};
  const shownOf = (step: CampaignStep): Shown => {
    const { detail, ...shown } = describeStep(step);
    return {
      ...{ id: step.id, ...shown },
      when:
        step.type === 'wait'
          ? detail
          : step.type === 'until'
            ? sayLimit(step.settings as unknown as UntilSettings, { language, locale })
            : sayWhen({ language, locale }, step.when),
      problem: problemsOf(step.id).join(' ') || undefined,
      warning: deletesContact(step) ? actions.cannotUndo : undefined,
      result: sayResult(step),
      waiting: results && step.type === 'wait' ? (results.steps[step.id]?.waiting ?? 0) : undefined,
    };
  };
  const started = results ? results.runs + results.spam : 0;
  const first: Shown = {
    ...{ id: startId, icon: look.icon, kind: look.short },
    title: look.name ?? look.choose,
    problem: problemsOf(startId).join(' ') || undefined,
    result: results && resultText.done(started, number(started)),
  };
  /** How many runs came to a step, or took a path. */
  const cameTo = (id?: string) => {
    const { done = 0, waiting = 0, failed = 0 } = results?.steps[id ?? ''] ?? {};
    return done + waiting + failed;
  };
  const tookPath = (row: string, column: number) => {
    if (row === startId) {
      return (column ? results?.spam : results?.runs) ?? 0;
    }
    const path = stepAt(row)?.paths?.[column]?.id;
    return results?.steps[row]?.paths[path ?? ''] ?? 0;
  };
  /** The more people come along, the wider the line. */
  const widthOf = (runs: number) =>
    results && started && runs ? Math.round(3 + 27 * Math.min(1, runs / started)) : 2;
  /** In the order of the list. */
  const all = [startId, ...every.map(({ id }) => id)];
  const stepAt = (id?: string) => stepsIn(history.now.current).find((step) => step.id === id);
  const titlesOf = (step: CampaignStep) =>
    step.id === startId ? text.routes : pathTitles(step, kinds, tools, text.pathAt);
  /** What the path of a place is called, or nothing on the first line. */
  const pathOf = ({ row, column = 0 }: Omit<Place, 'index'>) => {
    if (row === startId) {
      return isolate(sure(text.routes[column]));
    }
    const split = stepAt(row);
    return split && isolate(sure(titlesOf(split)[column]));
  };
  /** The number is in the name, because the label on the line is only for the eye. */
  const sayPath = (step: CampaignStep, column: number) => {
    const name = sure(titlesOf(step)[column]);
    const runs = tookPath(step.id, column);
    return results ? resultText.onPath(name, runs, number(runs)) : name;
  };
  const isThere = (id?: string) => all.some((one) => one === id);
  const isWide = view === 'canvas';
  const open = isThere(selected) ? selected : undefined;
  const tabbable = isThere(focused) ? focused : startId;

  const focus = (id: string) => {
    const element = elementOf(id);
    element?.focus({ preventScroll: true });
    element?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  /** Shows the settings, and goes there when someone uses the keyboard. */
  function show(id: string, inside: boolean) {
    flushSync(() => {
      setSelected(id);
      setFocused(id);
    });
    elementOf(id)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (inside) {
      const fields = document.querySelector<HTMLElement>('[data-fields]');
      const first = fields?.querySelector<HTMLElement>(
        ':is(input, button, select, textarea, a):not(:disabled)',
      );
      (first ?? fields)?.focus();
    }
  }
  function close() {
    const id = open;
    flushSync(() => setSelected(undefined));
    if (id) {
      focus(id);
    }
  }

  function put(next: CampaignStep[]) {
    flushSync(() => history.set(next));
  }
  const noFit = () => void toast({ kind: 'info', title: text.noFit, detail: text.noFitText });
  /** Says so when a step needs a contact, on the route of suspected spam. */
  function needsContact(step: CampaignStep, place: Place) {
    if (!isForSpam(history.now.current, place) || allSteps([step]).every(worksForSpam)) {
      return false;
    }
    toast({ kind: 'info', title: text.noFit, detail: text.noContactText });
    return true;
  }
  function add(step: CampaignStep, place: Place, inside = false) {
    const { current } = history.now;
    if (isFull(current)) {
      return void toast({ kind: 'info', title: text.full(number(campaignLimits.steps)) });
    }
    if (needsContact(step, place)) {
      return;
    }
    const next = insert(current, place, step);
    if (next === current) {
      return noFit();
    }
    put(next);
    const path = pathOf(place);
    setNews(
      path ? text.addedOn(nameOf(step), path) : text.added(nameOf(step), number(place.index + 1)),
    );
    show(step.id, inside);
    if (!inside && !phone) {
      focus(step.id);
    }
  }
  function move(id: string, place?: Place) {
    if (!place) {
      return;
    }
    const { current } = history.now;
    const from = sure(placeOf(current, id));
    if (needsContact(sure(stepAt(id)), place)) {
      return;
    }
    const next = moveTo(current, id, place);
    if (next === current) {
      const isSame = from.row === place.row && from.column === place.column;
      const stays = isSame && [from.index, from.index + 1].includes(place.index);
      return stays ? undefined : noFit();
    }
    put(next);
    const [path, name] = [pathOf(place), nameOf(sure(stepAt(id)))];
    const at = stepsIn(next).findIndex((step) => step.id === id);
    setNews(
      path
        ? text.movedOn(name, path)
        : text.moved(name, number(at + 1), number(stepsIn(next).length)),
    );
    if (!phone) {
      focus(id);
    }
  }
  function remove(id: string) {
    const { current } = history.now;
    const step = stepAt(id);
    if (!step) {
      return;
    }
    const place = sure(placeOf(current, id));
    put(without(current, id));
    const after = history.now.current;
    const list = listAt(after, place) ?? after;
    const next = (list[place.index] ?? list[place.index - 1])?.id ?? place.row ?? startId;
    flushSync(() => {
      setSelected(undefined);
      setFocused(next);
    });
    focus(next);
    const gone = allSteps(current).length - allSteps(after).length - 1;
    toast({
      title: gone ? text.removedAll(nameOf(step), gone, number(gone)) : text.removed(nameOf(step)),
      action: {
        label: text.undo,
        onClick: () => {
          if (history.now.current === after) {
            return takeStep('undo');
          }
          // Something else changed since then.
          const isBack = allSteps([step]).some(({ id }) => stepAt(id));
          if (!isBack && listAt(history.now.current, place)) {
            add(step, place);
          }
        },
      },
    });
  }
  /** A split with other settings can have other paths. */
  function change(step: CampaignStep, part: Partial<CampaignStep>, typing?: string) {
    const { current } = history.now;
    let next = changeStep(current, step.id, part);
    const paths =
      part.settings &&
      kinds
        .find(step)
        ?.screen?.paths?.(part.settings, tools)
        .map(({ id }) => id);
    const gone = step.paths?.findIndex(({ id }) => paths && !paths.includes(id)) ?? -1;
    if (paths) {
      next = withPaths(next, step.id, paths);
    }
    // Such as a path that is gone, where another one went on.
    if (paths && !fits(next)) {
      return noFit();
    }
    history.set(next, typing && `${step.id}:${typing}`);
    const count = gone < 0 ? 0 : allSteps(sure(sure(step.paths)[gone]).steps).length;
    if (!count) {
      return;
    }
    const after = history.now.current;
    toast({
      title: text.pathGone(isolate(sure(titlesOf(step)[gone])), count, number(count)),
      action: {
        label: text.undo,
        onClick: () => {
          if (history.now.current === after) {
            takeStep('undo');
          }
        },
      },
    });
  }
  /** The route of suspected spam. Without it, spam starts nothing. */
  function setSpam(on: boolean) {
    const { current } = history.now;
    const { steps, spam = [] } = routesOf(current);
    put(treeOf({ steps, spam: on ? [] : undefined }));
    setNews(on ? text.spamAdded : text.spamRemoved);
    const count = allSteps(spam).length;
    if (on || !count) {
      return;
    }
    const after = history.now.current;
    toast({
      title: text.pathGone(isolate(sure(text.routes[1])), count, number(count)),
      action: {
        label: text.undo,
        onClick: () => {
          if (history.now.current === after) {
            takeStep('undo');
          }
        },
      },
    });
  }
  function goOnAt(path: { row: string; column: number }, to?: string) {
    setJoining(undefined);
    put(join(history.now.current, path, to));
    const name = sure(pathOf(path));
    const target = stepAt(to);
    setNews(target ? text.joined(name, nameOf(target)) : text.ends(name));
  }
  function copy(step: CampaignStep) {
    if (keepStep(step)) {
      toast({ title: text.stepCopied });
    }
  }
  function takeStep(way: 'undo' | 'redo') {
    let done = false;
    flushSync(() => (done = history[way]()));
    if (!done) {
      return;
    }
    setNews(way === 'undo' ? text.undone : text.redone);
    // The step that had the focus can be gone.
    if (document.activeElement === document.body) {
      focus(isThere(focused) ? focused : startId);
    }
  }

  useImperativeHandle(handle, () => ({
    go(at) {
      if (at === 'steps' || at === 'spam') {
        document.querySelector<HTMLElement>(`[data-name="${at}"]`)?.focus();
      } else if (isThere(at)) {
        show(at, true);
      }
    },
    undo: () => takeStep('undo'),
    redo: () => takeStep('redo'),
  }));

  const opened = useRef(openAt);
  useEffect(() => {
    const element = opened.current && elementOf(opened.current);
    if (!element) {
      return;
    }
    element.focus({ preventScroll: true });
    // The canvas only then knows its size, and leaves space for the settings.
    const frame = requestAnimationFrame(() =>
      element.scrollIntoView({ block: 'center', inline: 'center' }),
    );
    return () => cancelAnimationFrame(frame);
  }, []);

  const fromNowhere = useNewest(takeStep);
  useEffect(() => {
    if (!mayEdit) {
      return;
    }
    function press(event: globalThis.KeyboardEvent) {
      const way = event.target === document.body && stepOf(event);
      if (!way) {
        return;
      }
      event.preventDefault();
      fromNowhere.current(way);
    }
    addEventListener('keydown', press);
    return () => removeEventListener('keydown', press);
  }, [mayEdit, fromNowhere]);

  /**
   * The keys of the editor: to walk through the steps, move, copy, paste, repeat and delete them.
   */
  function keys(event: KeyboardEvent<HTMLElement>) {
    const target = event.target as HTMLElement;
    const way = mayEdit && stepOf(event);
    if (way) {
      event.preventDefault();
      return target.closest('[popover]') ? undefined : takeStep(way);
    }
    const { step: id } = target.dataset;
    if (!id) {
      // From the settings back to the step. A list or a calendar that is open closes first.
      const isHandled = event.isDefaultPrevented() || target.closest('[popover]');
      if (event.key === 'Escape' && target.closest('aside') && !isHandled) {
        close();
      }
      return;
    }
    const index = all.indexOf(id);
    const step = stepAt(id);
    const place = step ? sure(placeOf(steps, id)) : { ...main, index: -1 };
    const after = { ...place, index: place.index + 1 };
    const isUpDown = event.key === 'ArrowDown' || event.key === 'ArrowUp';
    /** On the canvas, up and down go to the path above or below. In the list, all is one line. */
    const across = isWide && isUpDown && allSteps(steps).some(({ paths }) => paths);
    const rtl = getComputedStyle(target).direction === 'rtl';
    const forward =
      event.key === 'ArrowDown'
        ? 1
        : event.key === 'ArrowUp'
          ? -1
          : event.key === (rtl ? 'ArrowLeft' : 'ArrowRight')
            ? 1
            : event.key === (rtl ? 'ArrowRight' : 'ArrowLeft')
              ? -1
              : 0;
    if (event.metaKey || event.ctrlKey) {
      if (event.shiftKey || event.altKey || !mayEdit) {
        return;
      }
      const key = event.key.toLowerCase();
      if (key === 'c' && step) {
        copy(step);
      } else if (key === 'v') {
        const kept = keptStep();
        if (kept) {
          add(again(kept, newId), after);
        }
      } else if (key === 'd' && step) {
        add(again(step, newId), after);
      } else {
        return;
      }
      return event.preventDefault();
    }
    if (forward && event.altKey) {
      const by = forward > 0 ? 1 : -1;
      if (step && mayEdit) {
        move(id, (across ? placeAcross : placeBeside)(steps, id, by));
      }
    } else if (forward) {
      const next = across
        ? closest(target, forward)
        : isWide && step && forward < 0
          ? (sure(listAt(steps, place))[place.index - 1]?.id ?? place.row ?? startId)
          : all[index + forward];
      if (next) {
        go(next);
      }
    } else if (event.key === 'Home') {
      go(startId);
    } else if (event.key === 'End') {
      go(sure(all.at(-1)));
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && step && mayEdit) {
      remove(id);
    } else if (event.key === 'Escape' && open) {
      setSelected(undefined);
    } else {
      return;
    }
    event.preventDefault();
  }
  const go = (id: string) => {
    flushSync(() => setFocused(id));
    focus(id);
  };

  const { grab, shown } = useDrag<StepKind>({
    ...{ canvas: scroller, scroller, blocks: steps as unknown as Node[] },
    ...{ lookAt: lookAlong, sideways: true },
    onDrop(what, to) {
      const place = to as Place;
      if ('id' in what) {
        move(what.id, place);
      } else if ('type' in what) {
        add(newStep(what.type, tools, newId()), place);
      }
    },
  });

  /** Everything that can come at this place. */
  const choicesAt = (place: Place, isEnd: boolean): MenuItem[] => {
    const isSpam = isForSpam(steps, place);
    const kept = keptStep();
    const { row, column = 0 } = place;
    const mayJoin = isEnd && row && targetsOf(steps, place).length > 0;
    return [
      ...kinds.choices
        .filter((kind) => !isSpam || worksForSpam(kind))
        .map((kind) => ({
          ...{ label: kind.title, icon: kind.icon },
          onSelect: () => add(newStep(kind, tools, newId()), place, true),
        })),
      ...(kept || mayJoin ? ['divider' as const] : []),
      ...(kept
        ? [
            {
              ...{ label: text.paste, icon: ClipboardIcon },
              onSelect: () => add(again(kept, newId), place),
            },
          ]
        : []),
      ...(mayJoin
        ? [
            {
              ...{ label: text.goOn, icon: ArrowBendUpRightIcon },
              onSelect: () => setJoining({ row, column }),
            },
          ]
        : []),
    ];
  };
  /** `before` is the step in front of it, and `end` is the last place on its path. */
  const plus = (place: Place, before: string, end: boolean) => {
    const path = pathOf(place);
    const at = number(place.index + 1);
    return (
      <Menu
        items={choicesAt(place, end)}
        trigger={(open) => (
          <StepPlus
            {...open}
            between={!end}
            // Only the one after the step that has the focus, so Tab does not stop at all of them.
            tabIndex={end || before === tabbable ? 0 : -1}
            data-name={
              !end || (place.row && place.row !== startId)
                ? undefined
                : place.column
                  ? 'spam'
                  : 'steps'
            }
            aria-label={
              end
                ? path
                  ? text.addOn(path)
                  : text.addEnd
                : path
                  ? text.addOnAt(at, path)
                  : text.addAt(at)
            }
          />
        )}
      />
    );
  };
  const goesOnAt = (row: string, column: number, to: string) => {
    const target = stepAt(to);
    if (!target) {
      return null;
    }
    const said = text.goesOn(nameOf(target));
    return mayEdit ? (
      <Button
        type="button"
        kind="second"
        size="small"
        icon={ArrowBendUpRightIcon}
        className="max-w-60"
        onClick={() => setJoining({ row, column })}
      >
        <span className="truncate">{said}</span>
      </Button>
    ) : (
      <span className="text-small text-text-muted">{said}</span>
    );
  };

  const step = every.find(({ id }) => id === open);
  const common = { mayEdit, onClose: close, problems: open ? problemsOf(open) : [] };
  /** Suspected spam has no contact, so only the answers of the form are there. */
  const forSpam = useMemo(
    () => ({
      ...{ ...campaign, isSpam: true },
      tools: { ...tools, fields: tools.fields.filter(({ id }) => id.startsWith('entry:')) },
    }),
    [campaign, tools],
  );
  /** The settings of what is open: the start of the campaign or one step. */
  const panelFor = (className: string) =>
    open === startId ? (
      <StartPanel
        {...{ ...common, className, start, stay, exits, choices }}
        onChange={(start) => history.save({ start }, '')}
        onStay={(stay) => history.save({ stay }, '')}
        onExits={(exits) => history.save({ exits }, '')}
        spam={start.type === 'form' ? isSplit : undefined}
        onSpam={setSpam}
      />
    ) : (
      step && (
        <StepPanel
          key={step.id}
          {...{ ...common, className, step }}
          title={kinds.find(step)?.title ?? (step.kind || step.type)}
          icon={describeStep(step).icon}
          usual={describeStep({ ...step, name: undefined }).title}
          onChange={(part, typing) => change(sure(stepAt(step.id)), part, typing)}
          onMove={{
            ...(all[1] !== step.id && {
              earlier: () => move(step.id, placeBeside(steps, step.id, -1)),
            }),
            ...(placeBeside(steps, step.id, 1) && {
              later: () => move(step.id, placeBeside(steps, step.id, 1)),
            }),
          }}
          onDuplicate={
            isFull(steps) || step.paths
              ? undefined
              : () => {
                  const place = sure(placeOf(steps, step.id));
                  add(again(step, newId), { ...place, index: place.index + 1 });
                }
          }
          about={about?.(step)}
          before={emailsBefore(steps, step.id)}
          onCopy={() => copy(step)}
          onRemove={() => remove(step.id)}
        />
      )
    );
  const isOnSpam = step && isForSpam(steps, sure(placeOf(steps, step.id)));
  const panel = (className: string) =>
    isOnSpam ? (
      <CampaignContext value={forSpam}>{panelFor(className)}</CampaignContext>
    ) : (
      panelFor(className)
    );

  const props = ({ id, title, problem }: Shown) => ({
    ...{ problem, selected: id === open, 'data-step': id },
    tabIndex: id === tabbable ? 0 : -1,
    'aria-describedby': id === tabbable ? 'campaign-help' : undefined,
    onFocus: () => setFocused(id),
    // Enter and the space bar also click, and then the keyboard goes on in the settings.
    onClick: ({ detail }: { detail: number }) => show(id, detail === 0),
    onPointerDown: (event: React.PointerEvent) => {
      // A finger scrolls the canvas. It moves a step with the menu.
      if (id !== startId && mayEdit && isWide && event.pointerType !== 'touch') {
        grab(event, { id }, title);
      }
    },
  });

  const help = (
    <p id="campaign-help" className="sr-only">
      {mayEdit && text.help}
    </p>
  );
  const live = (
    <p role="status" className="sr-only">
      {news}
    </p>
  );

  const joinDialog = joining && stepAt(joining.row) && (
    <JoinDialog
      value={sure(stepAt(joining.row)).paths?.[joining.column]?.to}
      options={targetsOf(steps, joining).map((step) => ({
        ...{ value: step.id, label: describeStep(step).title },
        detail: `${describeStep(step).kind}, ${number(all.indexOf(step.id))}`,
      }))}
      onClose={() => setJoining(undefined)}
      onSave={(to) => goOnAt(joining, to)}
    />
  );
  /** The start of the campaign is in the same list as the first steps. */
  const itemsOf = (list: CampaignStep[], row?: string): (CampaignStep | undefined)[] =>
    row || isSplit ? list : [undefined, ...list];

  /** The steps below each other, with every path a bit further in. */
  function rows(list: CampaignStep[], at: Omit<Place, 'index'>, to?: string) {
    const items = itemsOf(list, at.row);
    const last = list.at(-1);
    const line = (place: Place, before: string) => {
      const end = place.index === list.length;
      if (end && last && endsHere(last)) {
        return null;
      }
      return (
        (mayEdit || !end) && (
          <span className="group/line relative ms-7 grid h-10 w-px place-items-center">
            <span aria-hidden className="absolute inset-y-0 w-0.5 bg-control-border/60" />
            {mayEdit && (
              <span className="absolute start-0 -translate-x-1/2 rtl:translate-x-1/2">
                {plus(place, before, end)}
              </span>
            )}
          </span>
        )
      );
    };
    return (
      <>
        {at.row && line({ ...at, index: 0 }, at.row)}
        <ol aria-label={at.row ? undefined : text.steps} className="flex min-w-0 grow flex-col">
          {items.map((step, n) => {
            const isStart = !step || step.id === startId;
            const one = isStart ? first : shownOf(step);
            const index = at.row ? n + 1 : n;
            return (
              <li key={one.id} className="flex flex-col">
                <ListStep
                  {...one}
                  {...props(one)}
                  place={isStart ? 0 : number(all.indexOf(step.id))}
                />
                {step?.paths ? (
                  <ul
                    aria-label={text.pathsOf(isStart ? isolate(first.title) : nameOf(step))}
                    className="ms-7 flex flex-col gap-4 border-s-2 border-control-border/60 ps-4 pt-4 max-sm:ps-3"
                  >
                    {step.paths.map(({ id, steps, to }, column) => (
                      <li key={id} aria-label={sayPath(step, column)} className="flex flex-col">
                        <PathName count={results && number(tookPath(step.id, column))}>
                          {sure(titlesOf(step)[column])}
                        </PathName>
                        {rows(steps, { row: step.id, column }, to)}
                      </li>
                    ))}
                  </ul>
                ) : (
                  line({ ...at, index }, one.id)
                )}
              </li>
            );
          })}
        </ol>
        {to && at.row && !last?.paths && (
          <div className="ps-3">{goesOnAt(at.row, sure(at.column), to)}</div>
        )}
      </>
    );
  }

  if (!isWide) {
    return (
      <div role="presentation" onKeyDown={keys} className="flex items-start gap-6">
        {help}
        {live}
        <div className="flex max-w-[640px] min-w-0 grow flex-col">
          {foot && <div className="mb-6">{foot}</div>}
          {rows(steps, {})}
        </div>
        {panel('sticky top-20 max-h-[calc(100dvh-6rem)] shrink-0')}
        {joinDialog}
      </div>
    );
  }

  const ways: Way[] = allSteps(steps).flatMap(({ id: row, paths = [] }) =>
    paths.flatMap(({ steps, to }, column): Way[] => {
      const point = endKey(row, column);
      const joins = to && !steps.at(-1)?.paths;
      return [
        { from: row, to: `${point}-start`, width: widthOf(tookPath(row, column)) },
        ...(joins ? [{ from: `${point}-end`, to, joins }] : []),
      ];
    }),
  );
  const straight = <span aria-hidden className="h-0.5 w-6 shrink-0 bg-control-border/60" />;

  /** The steps next to each other. After a split, its paths are below each other. */
  function row(list: CampaignStep[], at: Omit<Place, 'index'>, to?: string) {
    const last = list.at(-1);
    const between = (index: number, before: string) => {
      const width = widthOf(cameTo(list[index]?.id));
      return (
        <span
          data-place={mayEdit ? placeKey({ ...at, index }) : undefined}
          className="group/line relative grid h-14 w-11 shrink-0 place-items-center"
        >
          <span
            aria-hidden
            className={cx('absolute inset-x-0', width > 2 ? flowFill : 'bg-control-border/60')}
            style={{ height: width }}
          />
          {mayEdit && plus({ ...at, index }, before, false)}
        </span>
      );
    };
    const hasEnd = !last?.paths && !(last && endsHere(last));
    const joins = to && at.row && hasEnd;
    return (
      <>
        <ol
          aria-label={at.row ? undefined : text.steps}
          className={cx('flex shrink-0 items-center', !list.length && at.row && 'hidden')}
        >
          {itemsOf(list, at.row).map((step, n) => {
            const isStart = !step || step.id === startId;
            const one = isStart ? first : shownOf(step);
            // The start is the first one, but no step.
            const index = at.row ? n : n - 1;
            return (
              <li key={one.id} className="flex items-center">
                {!isStart && between(index, list[index - 1]?.id ?? at.row ?? startId)}
                <span data-point={one.id} className="flex shrink-0">
                  {one.tile ? (
                    <StepTile {...picked(one)} {...props(one)} waiting={one.waiting} />
                  ) : (
                    <StepCard
                      {...picked(one)}
                      {...props(one)}
                      result={one.result}
                      warning={one.warning}
                    />
                  )}
                </span>
                {step?.paths && (
                  <ul
                    aria-label={text.pathsOf(isStart ? isolate(first.title) : nameOf(step))}
                    className="ms-14 flex shrink-0 flex-col gap-8"
                  >
                    {step.paths.map(({ id, steps, to }, column) => (
                      <li
                        key={id}
                        aria-label={sayPath(step, column)}
                        className="flex min-h-20 items-center"
                      >
                        <span
                          data-point={`${endKey(step.id, column)}-start`}
                          className="flex shrink-0"
                        >
                          <PathName count={results && number(tookPath(step.id, column))}>
                            {sure(titlesOf(step)[column])}
                          </PathName>
                        </span>
                        {row(steps, { row: step.id, column }, to)}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ol>
        {hasEnd && (mayEdit || joins) && (
          <span
            data-place={mayEdit ? placeKey({ ...at, index: list.length }) : undefined}
            data-point={joins ? `${endKey(sure(at.row), sure(at.column))}-end` : undefined}
            className="flex shrink-0 items-center"
          >
            {straight}
            {mayEdit && plus({ ...at, index: list.length }, last?.id ?? at.row ?? startId, true)}
            {joins && (
              <span className="ms-2 flex">{goesOnAt(sure(at.row), sure(at.column), to)}</span>
            )}
          </span>
        )}
      </>
    );
  }

  return (
    <Room onKeyDown={keys}>
      {(fills) => (
        <>
          {help}
          {live}
          <div
            ref={scroller}
            className={cx(
              '-mx-14 flex min-h-0 grow overflow-auto px-14 max-lg:-mx-8 max-lg:px-8 max-sm:-mx-4 max-sm:px-4',
              // So the last step can come out from under the settings.
              open && fills && 'scroll-pe-[420px] pe-[420px]! max-lg:pe-[396px]!',
            )}
          >
            <div className={cx('m-auto ms-0 w-max shrink-0 py-6', mayEdit && fills && 'pb-44')}>
              <div data-canvas className="relative flex items-center">
                <PathLines ways={ways} />
                {row(steps, {})}
              </div>
            </div>
          </div>
          {mayEdit && (
            <Shelf
              kinds={kinds.choices}
              className={fills ? 'absolute start-0 bottom-0 z-10' : 'mt-4'}
              onAdd={(kind) => {
                const place = open && open !== startId ? placeOf(steps, open) : undefined;
                const next = step?.paths
                  ? { row: step.id, column: 0, index: 0 }
                  : place
                    ? { ...place, index: place.index + 1 }
                    : open === startId
                      ? { ...main, index: 0 }
                      : endPlace(steps);
                add(newStep(kind, tools, newId()), next);
              }}
              onGrab={(event, kind) => grab(event, { type: kind }, kind.title)}
            />
          )}
          {foot && (
            <div className={fills ? 'pointer-events-none absolute start-0 bottom-0' : 'mt-4'}>
              {foot}
            </div>
          )}
          {panel(fills ? 'absolute end-0 top-0 bottom-0 z-10' : 'mt-4')}
          {joinDialog}
          <DragShown shown={shown} newColumn="" />
        </>
      )}
    </Room>
  );
}

/** The end of the first line, or the first path that is still empty when it ends with a split. */
function endPlace(tree: CampaignStep[]): Place {
  const { steps } = routesOf(tree);
  const last = steps.at(-1);
  if (!last?.paths) {
    return { ...(hasRoutes(tree) && { row: startId, column: 0 }), index: steps.length };
  }
  for (const { id: row, paths = [] } of allSteps(steps)) {
    const column = paths.findIndex(({ steps, to }) => !steps.length && !to);
    if (column >= 0) {
      return { row, column, index: 0 };
    }
  }
  return { row: last.id, column: 0, index: 0 };
}

/** The step above or below this one, as someone sees them. */
function closest(from: HTMLElement, by: number) {
  const center = (element: Element) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    return { x: left + width / 2, y: top + height / 2 };
  };
  const own = center(from);
  const found = [
    ...sure(from.closest('[data-canvas]')).querySelectorAll<HTMLElement>('[data-step]'),
  ]
    .map((element) => ({ id: sure(element.dataset.step), ...center(element) }))
    .filter(({ y }) => (y - own.y) * by > 20)
    .map(({ id, x, y }) => ({ id, far: Math.hypot((x - own.x) * 2, y - own.y) }))
    .toSorted((one, other) => one.far - other.far);
  return found[0]?.id;
}

/** On the line to a path: who goes there. */
function PathName({ count, children }: { count?: string; children: string }) {
  return (
    <span
      aria-hidden
      className="flex w-fit max-w-48 rounded-tag bg-float px-2.5 py-1 text-small font-semibold shadow-[0_0_0_1px_var(--color-edge)] forced-colors:border"
      data-surface="white"
    >
      <bdi className="max-w-36 truncate">{children}</bdi>
      {count && <span className="ms-1.5 font-normal text-text-muted tabular-nums">{count}</span>}
    </span>
  );
}

/** As high as what is left of the window, unless that is too little. */
function Room({
  onKeyDown,
  children,
}: {
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  children: (fills: boolean) => ReactNode;
}) {
  const { element, room } = useRoom({ least: 440 });
  return (
    <div
      role="presentation"
      ref={element}
      onKeyDown={onKeyDown}
      className="relative flex min-h-[440px] flex-col"
      style={{ height: room }}
    >
      {children(room !== undefined)}
    </div>
  );
}

const picked = ({ icon, kind, title, when }: Shown) => ({ icon, kind, title, when });

/** The steps that someone can add. A click adds one after the step that is open, or at the end. */
function Shelf({
  kinds,
  className,
  onAdd,
  onGrab,
}: {
  kinds: StepKind[];
  className: string;
  onAdd: (kind: StepKind) => void;
  onGrab: (event: React.PointerEvent, kind: StepKind) => void;
}) {
  const text = useWords(campaignWords);
  return (
    <section
      aria-label={text.add}
      data-surface="white"
      className={cx(
        'w-fit max-w-full rounded-float bg-float p-3.5 shadow-panel forced-colors:border',
        className,
      )}
    >
      <header className="mb-3 flex flex-wrap items-baseline justify-between gap-x-6 px-1">
        <h2 className="font-semibold">{text.add}</h2>
        <p className="text-small text-text-muted">{text.addHint}</p>
      </header>
      <div className="flex max-h-44 flex-wrap gap-1.5 overflow-y-auto">
        {kinds.map((kind) => (
          <StepChoice
            key={kind.type}
            icon={kind.icon}
            title={kind.title}
            style={{ touchAction: 'none' }}
            onClick={() => onAdd(kind)}
            onPointerDown={(event) => onGrab(event, kind)}
          />
        ))}
      </div>
    </section>
  );
}

/** A step in the list. It says the same as on the canvas. */
function ListStep({
  icon,
  kind,
  title,
  when,
  problem,
  warning,
  selected,
  place,
  id: _id,
  tile: _tile,
  result,
  waiting: _waiting,
  ...props
}: Shown & { selected: boolean; place: string | number } & Omit<
    React.ComponentProps<'button'>,
    'title' | 'id'
  >) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      {...props}
      className={cx(
        'flex min-h-[58px] w-full items-center gap-3.5 rounded-card bg-float px-4 py-3 text-start',
        selected
          ? 'shadow-[0_0_0_2px_var(--color-link)] forced-colors:border-2'
          : problem
            ? 'shadow-[0_0_0_2px_var(--color-danger)] forced-colors:border-2'
            : 'shadow-[0_0_0_1px_var(--color-edge)] forced-colors:border',
      )}
    >
      <Glyph icon={icon} size={20} className="shrink-0 text-link" />
      <span className="min-w-0 grow wrap-anywhere">
        <span className="block font-semibold">
          <bdi>{title}</bdi>
        </span>
        <span className="block text-small text-text-muted">
          {[kind !== title && kind, when, result].filter(Boolean).join(' · ')}
        </span>
        {warning && <span className="block text-small font-medium text-danger">{warning}</span>}
        {problem && <span className="block text-small text-danger">{problem}</span>}
      </span>
      {Boolean(place) && <span className="text-small text-text-muted">{place}</span>}
    </button>
  );
}
