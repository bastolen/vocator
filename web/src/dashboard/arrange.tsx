import {
  ArrowDownIcon,
  ArrowsLeftRightIcon,
  ArrowUpIcon,
  DotsThreeIcon,
  PlusIcon,
  XIcon,
} from '@phosphor-icons/react';
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { api } from '@vocator/plugin-kit/screen';
import {
  Button,
  cx,
  Dialog,
  IconButton,
  Label,
  List,
  ListItem,
  Menu,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import type { Columns, DashboardLayout } from '../../../server/src/dashboard-layout.ts';
import { isolate } from '../activity-sentence.ts';
import { boxes, countAbove, DragHandle, DragShown, useDrag } from '../drag.tsx';
import { sure } from '../sure.ts';
import { usePhone, useWide } from '../use-phone.ts';
import { useQuickTask } from '../use-task.ts';
import { words } from '../words.ts';
import { addPart, crossPart, movePart, placeOf, removePart, stepPart } from './columns.ts';
import { dashboardWords } from './words.ts';

/** What someone can choose from. */
export interface PartInfo {
  id: string;
  title: string;
  description?: string;
}

/** What a part shows around itself while someone arranges the dashboard. */
interface PartTools {
  frame: (id: string, title: string, inside: ReactNode) => ReactNode;
}

const ArrangeContext = createContext<PartTools | undefined>(undefined);
/** Empty while nobody arranges anything. */
export const useArranging = () => useContext(ArrangeContext);

/** The line is above or below another part, in the column under the pointer. */
function look(list: HTMLElement, columns: Columns, id: string, x: number, y: number) {
  const away = ({ box }: { box: DOMRect }) => Math.max(box.left - x, x - box.right, 0);
  const all = boxes(list, 'column');
  const nearest = Math.min(...all.map(away));
  // On a narrow screen the columns are under each other.
  const near = all.filter((column) => away(column) === nearest);
  const over = near.findLast(({ box }) => box.top <= y) ?? sure(near[0]);
  const others = boxes(over.element, 'part').filter((part) => part.id !== id);
  const index = countAbove(others, y);
  const next = others[index]?.box.top;
  const last = others.at(-1)?.box.bottom;
  const top = next !== undefined ? next - 12 : last !== undefined ? last + 12 : over.box.top + 4;
  return {
    next: movePart(columns, id, Number(over.id), index),
    line: { left: over.box.left, width: over.box.width, top },
  };
}

/** The columns with their parts, and while `arranging` also everything to change them. */
export function Arrangement({
  layout,
  infos,
  arranging,
  onDone,
  onLayout,
  show,
  children,
}: {
  layout: DashboardLayout;
  infos: PartInfo[];
  arranging: boolean;
  onDone: () => void;
  /** What the server saved. */
  onLayout: (layout: DashboardLayout) => void;
  show: (id: string) => ReactNode;
  /** For when there are no parts. */
  children: ReactNode;
}) {
  const text = useWords(dashboardWords);
  const own = useWords(words);
  const { number } = useLanguage();
  const wide = useWide();
  const phone = usePhone();
  const quickly = useQuickTask();
  /** Another order than the saved one: while someone moves something, and until the server has it. */
  const [other, setOther] = useState<Columns>();
  const [said, setSaid] = useState('');
  const [open, setOpen] = useState<'add' | 'reset'>();
  const bar = useRef<HTMLDivElement>(null);
  const last = useRef<Promise<unknown>>(Promise.resolve());
  const wanted = useRef(0);
  const columns = other ?? layout.columns;
  const titleOf = (id: string) => infos.find((one) => one.id === id)?.title ?? id;

  // The button that someone chose is gone, so the keyboard would start at the top of the page again.
  useEffect(() => {
    if (arranging) {
      bar.current?.focus();
    }
  }, [arranging]);

  function describe(id: string, columns: Columns) {
    const { column, index } = placeOf(columns, id);
    const title = isolate(titleOf(id));
    if (wide) {
      return text.moved(title, number(index + 1), column ? text.right : text.left);
    }
    const before = column ? columns[0].length : 0;
    return text.movedNarrow(title, number(before + index + 1));
  }

  /** One after the other, so the last change is also the last one that the server gets. */
  function send(next: Columns | undefined, ask: () => Promise<DashboardLayout>, title: string) {
    const turn = ++wanted.current;
    setOther(next);
    last.current = last.current.then(async () => {
      await quickly(async () => {
        onLayout(await ask());
        toast({ title });
      });
      if (turn === wanted.current) {
        setOther(undefined);
      }
    });
  }
  function save(next: Columns, title: string) {
    if (JSON.stringify(next) === JSON.stringify(layout.columns)) {
      return setOther(undefined);
    }
    send(next, () => api('/dashboard/layout', { method: 'PUT', json: { columns: next } }), title);
  }

  const { list, shown, handle, isPicked } = useDrag<string, Columns>({
    ...{ layout: columns, look, keyOf: (id) => id },
    step(columns, id, key) {
      if (key === 'ArrowUp') {
        return stepPart(columns, id, -1, wide);
      }
      if (key === 'ArrowDown') {
        return stepPart(columns, id, 1, wide);
      }
      if (!wide || (key !== 'ArrowLeft' && key !== 'ArrowRight')) {
        return;
      }
      const isRtl = getComputedStyle(document.documentElement).direction === 'rtl';
      const to = (key === 'ArrowRight') === isRtl ? 0 : 1;
      return placeOf(columns, id).column === to ? columns : crossPart(columns, id);
    },
    onPreview: setOther,
    onSave: (columns, id) => save(columns, describe(id, columns)),
    onPicked: (state, id, columns) =>
      setSaid(
        state === 'moved'
          ? describe(id, columns)
          : text[state === 'picked' ? 'picked' : 'putBack'](isolate(titleOf(id))),
      ),
  });

  /** In another column it is another element, which does not have the focus yet. */
  const focusOn = (id: string, button = '[data-handle]') =>
    requestAnimationFrame(() =>
      list.current
        ?.querySelector<HTMLElement>(`[data-part="${CSS.escape(id)}"] ${button}`)
        ?.focus(),
    );

  function remove(id: string) {
    const all = columns.flat();
    const next = all[all.indexOf(id) + 1] ?? all[all.indexOf(id) - 1];
    save(removePart(columns, id), text.removed(isolate(titleOf(id))));
    if (next) {
      focusOn(next);
    } else {
      bar.current?.focus();
    }
  }

  function frame(id: string, title: string, inside: ReactNode) {
    const { column, index } = placeOf(columns, id);
    const isFirst = !index && (wide || !column);
    const isLast =
      index === sure(columns[column]).length - 1 && (wide || column === 1 || !columns[1].length);
    const go = (next: Columns) => {
      save(next, describe(id, next));
      focusOn(id, '[aria-haspopup=menu]');
    };
    return (
      <PartFrameToArrange
        {...{ id, title }}
        isHeld={shown?.what === id}
        handle={
          <DragHandle
            {...handle(id, title)}
            label={text.move(isolate(title))}
            isPicked={isPicked(id)}
          />
        }
        actions={
          <>
            <Menu
              align="end"
              items={[
                {
                  ...{ label: text.moveUp, icon: ArrowUpIcon, disabled: isFirst },
                  onSelect: () => go(stepPart(columns, id, -1, wide)),
                },
                {
                  ...{ label: text.moveDown, icon: ArrowDownIcon, disabled: isLast },
                  onSelect: () => go(stepPart(columns, id, 1, wide)),
                },
                // On a narrow screen there is only one column to see.
                ...(wide
                  ? [
                      {
                        ...{ label: text.moveAcross, icon: ArrowsLeftRightIcon },
                        onSelect: () => go(crossPart(columns, id)),
                      },
                    ]
                  : []),
              ]}
              trigger={(open) => (
                <IconButton {...open} icon={DotsThreeIcon} label={own.moreFor(isolate(title))} />
              )}
            />
            {phone ? (
              <IconButton
                icon={XIcon}
                label={text.removePart(isolate(title))}
                onClick={() => remove(id)}
              />
            ) : (
              <Button
                kind="quiet"
                size="small"
                icon={XIcon}
                aria-label={text.removePart(isolate(title))}
                onClick={() => remove(id)}
              >
                {text.remove}
              </Button>
            )}
          </>
        }
      >
        {inside}
      </PartFrameToArrange>
    );
  }

  function openAdd() {
    setOpen('add');
    // What is new keeps its label while the list is open.
    if (layout.others.some(({ isNew }) => isNew)) {
      api('/dashboard/layout/seen', { method: 'POST' }).catch(() => {});
    }
  }
  const closeAdd = () => {
    setOpen(undefined);
    const others = layout.others.map(({ id }) => ({ id, isNew: false }));
    onLayout({ ...layout, others });
  };

  const isEmpty = !columns.flat().length;
  // The default is drawn in rows. After that, a phone shows the left column and then the right one.
  const inRows = !wide && !layout.arranged && !arranging && !other;
  const [left, right] = columns;
  const shownColumns = inRows
    ? [
        Array.from({ length: Math.max(left.length, right.length) }, (_, row) => [
          left[row],
          right[row],
        ])
          .flat()
          .filter((id) => id !== undefined),
      ]
    : columns;
  return (
    // eslint-disable-next-line react/jsx-no-constructed-context-values -- A frame shows the newest order, so it changes every time.
    <ArrangeContext value={arranging ? { frame } : undefined}>
      {arranging && (
        <div
          ref={bar}
          tabIndex={-1}
          role="group"
          aria-label={text.arranging}
          className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-control outline-offset-4"
        >
          <p className="text-text-muted">{text.howToArrange}</p>
          <div className="flex flex-wrap items-center gap-2">
            {(layout.arranged || other) && (
              <Button kind="quiet" onClick={() => setOpen('reset')}>
                {text.reset}
              </Button>
            )}
            <Button kind="second" icon={PlusIcon} onClick={openAdd}>
              {text.add}
            </Button>
            <Button onClick={onDone}>{text.done}</Button>
          </div>
        </div>
      )}
      {isEmpty && !arranging ? (
        children
      ) : (
        <div
          ref={list}
          className={cx(
            'grid lg:grid-cols-2',
            arranging ? 'gap-6 lg:gap-x-11' : 'gap-10 lg:gap-x-18',
          )}
        >
          {shownColumns.map((ids, column) => (
            <div
              // eslint-disable-next-line react/no-array-index-key -- Its place is what makes it this one.
              key={column}
              data-column={column}
              className={cx(
                'flex min-w-0 flex-col',
                arranging ? 'gap-6' : 'gap-10',
                !ids.length && !wide && 'hidden',
              )}
            >
              {ids.map((id) => show(id))}
              {arranging && !ids.length && (
                <p className="rounded-card border border-dashed border-control-border p-6 text-center text-text-muted">
                  {text.emptyColumn}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
      <DragShown shown={shown} />
      <p role="status" className="sr-only">
        {said}
      </p>
      {open === 'add' && (
        <AddDialog
          parts={layout.others.flatMap(({ id, isNew }) => {
            const info = infos.find((one) => one.id === id);
            return info ? [{ ...info, isNew }] : [];
          })}
          onClose={closeAdd}
          onAdd={(id) => {
            closeAdd();
            save(addPart(columns, id), text.added(isolate(titleOf(id))));
            focusOn(id);
          }}
        />
      )}
      {open === 'reset' && (
        <Dialog
          open
          onClose={() => setOpen(undefined)}
          title={text.resetTitle}
          onSubmit={() => {
            setOpen(undefined);
            send(other, () => api('/dashboard/layout', { method: 'DELETE' }), text.resetDone);
            // The dialog gives the focus to its button, and that goes away.
            requestAnimationFrame(() => bar.current?.focus());
          }}
          actions={
            <>
              <Button type="button" kind="second" onClick={() => setOpen(undefined)}>
                {own.cancel}
              </Button>
              <Button>{text.reset}</Button>
            </>
          }
        >
          <p>{text.resetText}</p>
        </Dialog>
      )}
    </ArrangeContext>
  );
}

function PartFrameToArrange({
  id,
  title,
  handle,
  actions,
  isHeld,
  children,
}: {
  id: string;
  title: string;
  handle: ReactNode;
  actions: ReactNode;
  isHeld: boolean;
  children: ReactNode;
}) {
  const heading = useId();
  return (
    <section
      data-part={id}
      aria-labelledby={heading}
      className={cx(
        'min-w-0 rounded-card p-5 shadow-[0_0_0_1.5px_var(--color-control-border)] forced-colors:border',
        isHeld && 'opacity-40',
      )}
    >
      <header className="mb-3 flex items-center gap-1">
        {handle}
        <h2 id={heading} className="min-w-0 grow text-subheading font-semibold wrap-anywhere">
          <bdi>{title}</bdi>
        </h2>
        {actions}
      </header>
      {/* Nobody opens a page by accident while they move things. */}
      <div inert>{children}</div>
    </section>
  );
}

function AddDialog({
  parts,
  onClose,
  onAdd,
}: {
  parts: (PartInfo & { isNew: boolean })[];
  onClose: () => void;
  onAdd: (id: string) => void;
}) {
  const text = useWords(dashboardWords);
  const own = useWords(words);
  return (
    <Dialog
      open
      onClose={onClose}
      width="medium"
      title={text.add}
      actions={
        <Button type="button" kind="second" onClick={onClose}>
          {own.close}
        </Button>
      }
    >
      {parts.length ? (
        <List>
          {parts.map(({ id, title, description, isNew }) => (
            <ListItem
              key={id}
              title={
                <span className="flex flex-wrap items-center gap-2">
                  <bdi>{title}</bdi>
                  {isNew && <Label>{text.new}</Label>}
                </span>
              }
              detail={description}
              after={
                <Button
                  type="button"
                  kind="second"
                  size="small"
                  aria-label={text.addPart(isolate(title))}
                  onClick={() => onAdd(id)}
                >
                  {text.addShort}
                </Button>
              }
            />
          ))}
        </List>
      ) : (
        <p className="text-text-muted">{text.nothingToAdd}</p>
      )}
    </Dialog>
  );
}
