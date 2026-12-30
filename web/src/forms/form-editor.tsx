import {
  ArrowClockwiseIcon,
  ArrowCounterClockwiseIcon,
  ListChecksIcon,
  SlidersHorizontalIcon,
} from '@phosphor-icons/react';
import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type Ref,
} from 'react';
import { flushSync } from 'react-dom';

import {
  afterDraw,
  Button,
  cx,
  Dialog,
  goTo,
  IconButton,
  SidePanel,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import {
  directionOf,
  hasSteps,
  type FormBlock,
  type FormContent,
  type Question,
} from '../../../server/src/form-content.ts';
import type { FormProblem } from '../../../server/src/form-problems.ts';
import { stepOf, useHistory } from '../editor/history.ts';
import { AddMenu, DragShown, filled, Path, sticky, stickyAdder } from '../editor/parts.tsx';
import {
  closestPlace,
  find,
  fits,
  inOrder,
  insert,
  moveTo,
  pathTo,
  putBeside,
  remove,
  replace,
  step,
  type Place,
  type Step,
} from '../editor/tree.ts';
import type { Around } from '../emails/bar-place.ts';
import { newId } from '../emails/draft.ts';
import { typeAtEnd } from '../emails/rich-text.tsx';
import { useDrag, type Dragged, type Target } from '../emails/use-drag.ts';
import { emailWords } from '../emails/words.ts';
import { sure } from '../sure.ts';
import { useNewest } from '../use-newest.ts';
import { useRoom } from '../use-room.ts';
import { words } from '../words.ts';
import { duplicate, followOptions, isColumns, newBlock, type FormAdded } from './blocks.ts';
import { AnyBlock, formIcons, type FormTools } from './form-block.tsx';
import { deskColor, FormPaper, useFormLook } from './form-look.tsx';
import { FormSettings, messages } from './form-settings.tsx';
import { useNameOfKind, usePluginQuestions } from './plugin-questions.tsx';
import { submitLook } from './question-look.tsx';
import { QuestionPanel, useKindGroups } from './question-panel.tsx';
import { formWords } from './words.ts';

/** What Undo can change. */
type Made = Pick<
  FormContent,
  'blocks' | 'texts' | 'after' | 'sending' | 'actions' | 'theme' | 'look'
>;

/**
 * The form itself, where someone writes, adds and moves questions. It works as the editor for emails,
 * and shares its parts with it.
 */
export function FormEditor({
  content: { blocks, texts, after, sending, actions, theme, look },
  published,
  onChange,
  problems,
  say,
  go,
}: {
  content: FormContent;
  /** The questions of the published version by their id. */
  published: ReadonlyMap<string, Question>;
  onChange: (made: Made) => void;
  /** What to show at the questions. */
  problems: FormProblem[];
  say: (problem: FormProblem) => string;
  /** Gets what brings someone to a problem in the list above the form. */
  go: Ref<(at: string) => void>;
}) {
  const text = useWords(formWords);
  const frame = useWords(emailWords);
  const own = useWords(words);
  const { number } = useLanguage();
  const canvas = useRef<HTMLOListElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  /** Nothing is the whole form. */
  const [selected, setSelected] = useState<Step>();
  /** Whether someone chose the whole form. Nobody did when it just opened. */
  const [whole, setWhole] = useState(false);
  /** The block that the switch in the panel goes back to. */
  const [last, setLast] = useState<Step>();
  const [sheet, setSheet] = useState(false);
  const [news, setNews] = useState('');
  const [side, setSide] = useState<HTMLElement | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const middle = useRef<HTMLDivElement>(null);
  const free = useRef<HTMLSpanElement>(null);
  const adder = useRef<HTMLDivElement>(null);
  // The space below it is that of `Page`.
  const { element: desk, room } = useRoom({ least: 200 });
  const history = useHistory<FormBlock, Made>(
    { blocks, texts, after, sending, actions, theme, look },
    onChange,
  );
  const { now } = history;
  const shownLook = useFormLook({ theme, look });
  const nameOfKind = useNameOfKind();
  const { iconOf } = usePluginQuestions();
  const path = pathTo(blocks, selected);
  const chosen = path.length
    ? inOrder(blocks).find(({ id }) => id === sure(path.at(-1)).id)
    : undefined;
  const column = path.at(-1)?.column;

  function barRoom(): Around {
    const box = sure(free.current).getBoundingClientRect();
    const { left, right, top, bottom } = sure(scroller.current).getBoundingClientRect();
    // Without a scrollbar of its own, the form is as far in view as the window goes.
    const view = room
      ? { left, right, top, bottom }
      : { left, right, top: Math.max(top, 0), bottom: Math.min(bottom, innerHeight) };
    return { view, middle: sure(middle.current).getBoundingClientRect(), row: box };
  }

  function select(next?: Step) {
    if (selected) {
      setLast(selected);
    }
    setWhole(!next);
    setSelected(next);
  }

  function focus(id?: string, column?: number) {
    if (id === undefined) {
      return paper.current?.focus({ preventScroll: true });
    }
    const element = canvas.current?.querySelector<HTMLElement>(
      column === undefined ? `[data-block="${id}"]` : `[data-row="${id}"][data-column="${column}"]`,
    );
    element?.focus();
    // The browser does not scroll to something that had the focus already.
    element?.scrollIntoView({ block: 'nearest' });
  }

  /** The settings of the whole form, next to it or in a dialog. */
  function openSettings(field: string) {
    flushSync(() => select());
    if (!side?.parentElement?.checkVisibility()) {
      flushSync(() => setSheet(true));
    }
    // The actions and the messages are each behind one button.
    const isMessage = messages.some((key) => field === `texts-${key}`);
    goTo(field.startsWith('action-') ? 'actions' : isMessage ? 'messages' : field);
  }
  useImperativeHandle(
    go,
    () => (at) => void (/^(texts|after|sending|action)-/.test(at) ? openSettings(at) : goTo(at)),
  );

  /** The form itself is everywhere where no question is. */
  function press(event: MouseEvent) {
    const target = event.target as HTMLElement;
    // The settings of a question are somewhere else on the page, but their clicks come here too.
    if (!middle.current?.contains(target)) {
      return;
    }
    if (event.button || target.closest('[data-block], button, input, [popover], nav')) {
      return;
    }
    const { offsetX } = event.nativeEvent;
    // The scrollbar.
    if (target === scroller.current && (offsetX < 0 || offsetX >= target.clientWidth)) {
      return;
    }
    event.preventDefault();
    focus();
  }

  /** Says where a question is now, for someone who does not see it. */
  function tell(id: string) {
    const found = find(now.current, id);
    if (!found) {
      return;
    }
    const { place, block, count } = found;
    const where = frame.movedTo(nameOfKind(block), number(place.index + 1), number(count));
    setNews(
      place.row === undefined
        ? where
        : `${where}, ${place.column === undefined ? frame.inGroup : frame.inColumn(number(place.column + 1))}`,
    );
  }

  function show(next: FormBlock[], id: string) {
    if (next === now.current) {
      return;
    }
    flushSync(() => {
      history.set(next);
      setSelected({ id });
    });
    focus(id);
    flushSync(() => tell(id));
  }

  /** After the question that is selected. Without one, at the end. */
  function placeAfter(): Place {
    const found = selected && find(now.current, selected.id);
    if (!found) {
      return { index: now.current.length };
    }
    const inside = isColumns(found.block) && found.block.columns[selected.column ?? -1];
    if (inside) {
      return { row: selected.id, column: selected.column, index: inside.blocks.length };
    }
    return { ...found.place, index: found.place.index + 1 };
  }

  const make = (type: FormAdded) => newBlock(type, newId(), now.current, text);

  function add(type: FormAdded, place = placeAfter()) {
    const block = make(type);
    show(insert(now.current, block, closestPlace(now.current, block, place)), block.id);
    // Someone who adds a question wants to type. The menu gives the focus back to its button first.
    afterDraw(() => write(block.id, 'end') || focus(block.id));
  }

  function drop(what: Dragged<FormAdded>, to: Target) {
    if ('pattern' in what) {
      return;
    }
    const { current } = now;
    const block = 'id' in what ? find(current, what.id)?.block : make(what.type);
    if (!block) {
      return;
    }
    const next =
      'beside' in to
        ? putBeside(current, block, to, newId())
        : 'id' in what
          ? moveTo(current, block.id, to)
          : insert(current, block, to);
    show(next, block.id);
  }

  /** Goes on typing in a question. Says whether there is something to type in. */
  function write(id: string, caret?: 'end') {
    const element = canvas.current?.querySelector<HTMLElement>(`[data-block="${id}"] .tiptap`);
    if (!element) {
      return false;
    }
    if (caret) {
      typeAtEnd(element);
    } else {
      element.focus();
    }
    element.scrollIntoView({ block: 'nearest' });
    return true;
  }

  const { grab, shown } = useDrag<FormAdded>({ canvas, scroller, blocks, onDrop: drop });

  const tools: FormTools = {
    blocks,
    published,
    selected: path.at(-1),
    side,
    around: barRoom,
    dragged: shown && 'id' in shown.drag.what ? (shown.drag.what.id as string) : undefined,
    select,
    focus: () => focus(selected?.id, selected?.column),
    errorOf: (id) => problems.filter(({ at }) => at === id).map(say),
    change(block, what = block.id) {
      const before = find(now.current, block.id)?.block;
      const next = replace(now.current, block);
      history.set(before ? followOptions(next, before, block) : next, what);
    },
    move(id, way) {
      const to = step(now.current, id, way);
      // The menu gives the focus back to its button first.
      if (to) {
        requestAnimationFrame(() => show(moveTo(now.current, id, to), id));
      }
    },
    copy(id) {
      const found = find(now.current, id);
      if (!found) {
        return;
      }
      const block = duplicate(found.block, now.current, newId);
      const place = { ...found.place, index: found.place.index + 1 };
      show(insert(now.current, block, place), block.id);
    },
    remove(id) {
      const found = find(now.current, id);
      if (!found) {
        return;
      }
      const all = inOrder(now.current).map(({ id }) => id);
      const next = remove(now.current, id);
      const left = new Set(inOrder(next).map(({ id }) => id));
      const at = all.indexOf(id);
      const near =
        all.slice(at).find((id) => left.has(id)) ?? all.slice(0, at).findLast((id) => left.has(id));
      flushSync(() => {
        history.set(next);
        setSelected(near ? { id: near } : undefined);
      });
      if (near) {
        focus(near);
      } else {
        adder.current?.querySelector('button')?.focus();
      }
      toast({
        title: frame.blockRemoved(nameOfKind(found.block)),
        action: { label: frame.undo, onClick: () => putBack.current(found.block, found.place) },
      });
    },
    grab: (event, id) => {
      const block = find(now.current, id)?.block;
      if (block) {
        grab(event, { id }, nameOfKind(block));
      }
    },
    adder: (row, column) => (
      <Adder
        place="inside"
        spot={{ row, column }}
        onAdd={(type) => add(type, { row, column, index: 0 })}
      />
    ),
  };

  // The toast stays while someone goes on writing, so it needs what is there by then.
  const putBack = useNewest((block: FormBlock, place: Place) => {
    if (find(now.current, block.id)) {
      return;
    }
    const row = place.row !== undefined && find(now.current, place.row);
    const at = row ? place : { index: Math.min(place.index, blocks.length) };
    show(insert(now.current, block, at), block.id);
  });

  function takeStep(way: 'undo' | 'redo') {
    const last = selected?.id;
    const before = document.activeElement;
    const typing = before?.matches('.tiptap');
    let done = false;
    flushSync(() => {
      done = history[way]();
      if (done) {
        setNews(way === 'undo' ? frame.undone : frame.redone);
      }
    });
    // The question went to another place or away, and the browser forgot where someone was.
    if (!done || !last || before === document.body || document.activeElement !== document.body) {
      return;
    }
    const next = find(now.current, last) ? last : now.current[0]?.id;
    if (next && !(typing && write(next, 'end'))) {
      focus(next);
    }
  }

  // Without this, the browser would undo in the text of a question, and Tiptap does not know that.
  const stepFromNowhere = useNewest(takeStep);
  useEffect(() => {
    function press(event: globalThis.KeyboardEvent) {
      const way = event.target === document.body && stepOf(event);
      if (way) {
        event.preventDefault();
        return stepFromNowhere.current(way);
      }
      // The search works from anywhere, also when nothing in the form has the focus.
      if (event.key !== '/' || !(event.metaKey || event.ctrlKey) || event.altKey) {
        return;
      }
      if (document.querySelector('dialog[open]')) {
        return;
      }
      event.preventDefault();
      const search = desk.current?.querySelector<HTMLInputElement>('[data-search]');
      if (search?.checkVisibility()) {
        search.focus();
        return search.select();
      }
      // Without room for the panel, the same questions are in a menu.
      middle.current?.querySelector<HTMLElement>('[data-add] button')?.click();
    }
    addEventListener('keydown', press);
    return () => removeEventListener('keydown', press);
  }, [desk, stepFromNowhere]);

  /**
   * The keys of the paper: undo, the arrows between blocks, and Escape to what is around a block.
   */
  function keys(event: KeyboardEvent<HTMLElement>) {
    const target = event.target as HTMLElement;
    const way = stepOf(event);
    if (way) {
      // Also in a field: the Undo of the browser goes on in the text of the form, without Tiptap.
      event.preventDefault();
      // What someone types there is only in the form after they save it.
      return target.closest('[popover]') ? undefined : takeStep(way);
    }
    const { block: id, row, column } = target.dataset;
    const whole = target === paper.current;
    if (!(id || row || whole) || event.altKey) {
      return;
    }
    if (event.key === 'Escape' && !whole) {
      event.preventDefault();
      const up = path.at(-2);
      return focus(up?.id, up?.column);
    }
    if (event.key === 'Enter' && !id) {
      event.preventDefault();
      return target.querySelector<HTMLElement>('[data-block], button')?.focus();
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
      return;
    }
    event.preventDefault();
    const all = inOrder(blocks);
    // From a column, the arrows go to the blocks around the start of its row.
    const at = all.findIndex((block) => block.id === (id ?? row));
    const next = event.key === 'ArrowDown' ? all[at + 1] : all[at - (column ? 0 : 1)];
    if (next) {
      focus(next.id);
    } else if (event.key === 'ArrowUp' && !whole) {
      focus();
    }
  }

  const settings = (
    <FormSettings
      {...{ texts, after, sending, actions, theme, look, problems, say }}
      onActions={(actions) => history.save({ actions }, '')}
      onSending={(changed) =>
        history.save(
          { sending: changed },
          // Another picture is a step of its own.
          changed?.picture === sending?.picture ? 'sending text' : '',
        )
      }
      themeName={shownLook.name}
      isThemeDeleted={shownLook.deleted}
      onLook={(change) => history.save(change, '')}
      hasSteps={hasSteps(blocks)}
      onAfter={(change) =>
        history.save(
          { after: { ...history.all.current.after, ...change } },
          // Another choice is a step of its own.
          'type' in change ? '' : `after ${Object.keys(change)}`,
        )
      }
      onChange={(change) =>
        history.save(
          { texts: { ...history.all.current.texts, ...change } },
          `texts ${Object.keys(change)}`,
        )
      }
    />
  );

  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- The keys come from what is inside it.
    <section aria-label={text.questions} onKeyDown={keys} className="flex flex-col gap-4">
      <p role="status" className="sr-only">
        {news}
      </p>
      {/* One background, with the panels and the form on it. */}
      <div
        ref={desk}
        style={{ height: room }}
        className={cx(
          '@container/desk flex gap-4 rounded-float bg-surface-strong p-4 max-sm:-mx-4 max-sm:rounded-none max-sm:p-3 sm:low:p-2.5',
          !room && 'items-start',
        )}
      >
        <QuestionPanel
          onAdd={(type) => add(type)}
          onGrab={grab}
          onLeave={() => focus(selected?.id, selected?.column)}
          isLow={!!room && room < 400}
          className={cx('hidden @3xl/desk:flex', room ? 'shrink-0' : stickyAdder)}
        />
        <div
          ref={middle}
          role="presentation"
          onMouseDown={press}
          className="@container/email relative flex min-w-0 grow flex-col self-stretch"
        >
          <div className="flex h-11 shrink-0 items-center gap-1">
            <span data-add className="@3xl/desk:hidden">
              <Adder onAdd={(type) => add(type)} />
            </span>
            {/* The bar of the first question can be here. */}
            <span ref={free} className="grow" />
            <IconButton
              icon={SlidersHorizontalIcon}
              label={text.formSettings}
              onClick={() => setSheet(true)}
              className="@4xl/desk:hidden"
            />
            <IconButton
              icon={ArrowCounterClockwiseIcon}
              mirror
              label={frame.undo}
              disabled={!history.canUndo}
              onClick={() => takeStep('undo')}
            />
            <IconButton
              icon={ArrowClockwiseIcon}
              mirror
              label={frame.redo}
              disabled={!history.canRedo}
              onClick={() => takeStep('redo')}
            />
          </div>
          <div
            ref={scroller}
            className={cx(
              '-mx-1 mt-3 rounded-tag px-3 pt-5 max-sm:px-1 @max-lg/email:mt-10 sm:low:mt-1',
              !!room && 'min-h-0 grow scroll-py-6 overflow-y-auto',
              // Around all of it, so it is in view wherever someone scrolled to.
              whole && !chosen && 'outline-2 outline-offset-2 outline-action',
            )}
            style={{ background: deskColor }}
          >
            <FormPaper
              ref={paper}
              style={shownLook.style}
              data-canvas
              role="group"
              tabIndex={0}
              aria-label={text.form}
              onFocus={(event) => event.target === event.currentTarget && select()}
              direction={directionOf(blocks)}
            >
              <ol ref={canvas} aria-label={text.questions} className="min-h-10">
                {blocks.map((block) => (
                  <li key={block.id}>
                    <AnyBlock block={block} tools={tools} />
                  </li>
                ))}
              </ol>
              {!blocks.length && (
                <p className="v-tools p-6 text-center text-(--vf-muted)">{text.empty}</p>
              )}
              <div className="p-2.5">
                <button
                  type="button"
                  aria-label={`${text.submitButton}: ${texts.submit}`}
                  onClick={() => openSettings('texts-submit')}
                  className={cx(submitLook, 'w-full wrap-anywhere outline-offset-2')}
                >
                  {texts.submit || text.write.submit}
                </button>
              </div>
            </FormPaper>
            {/* Follows the last question, but is not on the paper: it is a part of the builder. */}
            <div
              ref={adder}
              data-end
              // While someone drags, only the line matters.
              className={cx('mx-auto max-w-[640px] py-3', shown && '[&_button]:invisible')}
            >
              <Adder place="end" onAdd={(type) => add(type, { index: blocks.length })} />
            </div>
          </div>
          <Path
            steps={[
              { name: text.form },
              ...path.map((step) => ({
                step,
                name:
                  step.column === undefined
                    ? nameOfKind(sure(find(blocks, step.id)).block)
                    : frame.columnAt(number(step.column + 1)),
              })),
            ]}
            onSelect={(step) => focus(step?.id, step?.column)}
          />
        </div>
        <SidePanel
          label={frame.settings}
          title={text.form}
          icon={ListChecksIcon}
          tabs={
            blocks.length
              ? {
                  label: frame.settingsFor,
                  tabs: [
                    { id: 'form', title: text.form, icon: ListChecksIcon },
                    {
                      id: 'block',
                      title: !chosen
                        ? frame.block
                        : column === undefined
                          ? nameOfKind(chosen)
                          : frame.columnAt(number(column + 1)),
                      icon:
                        chosen &&
                        (chosen.type === 'plugin' ? iconOf(chosen) : formIcons[chosen.type]),
                    },
                  ],
                  value: chosen ? 'block' : 'form',
                  onChange: (tab) =>
                    select(
                      tab === 'form'
                        ? undefined
                        : (selected ?? pathTo(blocks, last).at(-1) ?? { id: sure(blocks[0]).id }),
                    ),
                }
              : undefined
          }
          width={280}
          className={cx('hidden @4xl/desk:flex', room ? filled : sticky)}
        >
          <div ref={setSide} className="empty:hidden" />
          {!chosen && !sheet && (
            <div role="presentation" onKeyDown={(event) => event.key === 'Escape' && focus()}>
              {settings}
            </div>
          )}
        </SidePanel>
      </div>
      <Dialog
        open={sheet}
        onClose={() => setSheet(false)}
        title={text.formSettings}
        actions={
          <Button type="button" onClick={() => setSheet(false)}>
            {own.done}
          </Button>
        }
      >
        {sheet && settings}
      </Dialog>
      <DragShown shown={shown} newColumn={frame.newColumn} />
    </section>
  );
}

function Adder({
  onAdd,
  place,
  spot,
}: {
  onAdd: (type: FormAdded) => void;
  /** Where the question comes: at the end of the form, or in an empty column or group. */
  place?: 'end' | 'inside';
  /** That column or group, where not everything fits. */
  spot?: Omit<Place, 'index'>;
}) {
  const text = useWords(formWords);
  const frame = useWords(emailWords);
  const choices = useKindGroups().flatMap(({ kinds }) =>
    kinds
      .filter(({ type }) => !spot || typeof type !== 'string' || fits([], type, spot))
      .map(({ type, name, icon }) => ({
        ...{ key: typeof type === 'string' ? type : `${type.plugin}/${type.question}` },
        ...{ label: name, icon, onSelect: () => onAdd(type) },
      })),
  );
  return <AddMenu label={text.add} short={frame.addHere} place={place} choices={choices} />;
}
