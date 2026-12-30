import {
  CopyIcon,
  DotsSixVerticalIcon,
  SlidersHorizontalIcon,
  TrashIcon,
} from '@phosphor-icons/react';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';

import {
  Button,
  cx,
  Dialog,
  IconButton,
  Key,
  Menu,
  useWords,
  type MenuItem,
} from '@vocator/ui-kit';

import { altKey } from '../device.ts';
import { placeBar, type Around } from '../emails/bar-place.ts';
import { emailWords } from '../emails/words.ts';
import { sure } from '../sure.ts';
import { useNewest } from '../use-newest.ts';
import { words } from '../words.ts';
import type { step, Step } from './tree.ts';

export type Way = Parameters<typeof step>[2];

/** What the frame around a block needs from the editor. */
export interface FrameTools {
  selected?: Step;
  /** The block that someone drags now. */
  dragged?: string;
  errorOf: (id: string) => string[];
  select: (step: Step) => void;
  /** Puts the keyboard at what is selected. */
  focus: () => void;
  move: (id: string, way: Way) => void;
  copy: (id: string) => void;
  remove: (id: string) => void;
  grab: (event: PointerEvent, id: string) => void;
  /** The side of the editor that shows the settings of the selected block. */
  side: HTMLElement | null;
  /** What the bar of a block has to stay in. */
  around: () => Around;
}

/** Keeps the selection in the text while someone presses a button. */
export const keepFocus = (event: { preventDefault: () => void }) => event.preventDefault();

/** Everything around a block: its frame, its toolbar and the keys. */
export function BlockFrame({
  id,
  label,
  tools,
  moves,
  extra,
  settings,
  together,
  children,
  onEnter,
  enterTo,
}: {
  id: string;
  label: string;
  tools: FrameTools;
  /** What is in the menu to move it. */
  moves: MenuItem[];
  /** Buttons for text. */
  extra?: ReactNode;
  /** Everything in the panel for this block. */
  settings?: ReactNode;
  /** For when it is one of several blocks that someone selected. */
  together?: { label: string; bar: ReactNode; side: ReactNode };
  children: ReactNode;
  /** Goes into the block from the keyboard. */
  onEnter?: () => void;
  /** What that is for, to say so. */
  enterTo: string;
}) {
  const text = useWords(emailWords);
  const own = useWords(words);
  const bar = useRef<HTMLDivElement>(null);
  const inside = tools.selected?.id === id;
  const selected = inside && tools.selected?.column === undefined;
  const errors = tools.errorOf(id);
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  /** Where someone was before the toolbar. */
  const before = useRef<HTMLElement>(null);
  /** Where there is no room for a side, the settings are in a dialog. */
  const [sheet, setSheet] = useState(false);
  function openSettings() {
    if (!tools.side?.checkVisibility()) {
      return setSheet(true);
    }
    tools.side.querySelector<HTMLElement>('input, button')?.focus();
  }

  /**
   * The keys on a block: F10 to its buttons, Alt with an arrow to move it, and Delete to remove it.
   */
  function keys(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'F10' && event.altKey && bar.current) {
      event.preventDefault();
      event.stopPropagation();
      const { activeElement } = document;
      if (bar.current.contains(activeElement)) {
        return;
      }
      before.current = activeElement as HTMLElement;
      // It hides where there is no room, and then nothing in it can have the focus.
      bar.current.style.visibility = '';
      return bar.current.querySelector<HTMLElement>(':scope > button')?.focus();
    }
    const here = event.target === event.currentTarget;
    // Not in the address of a link, which has its own keys.
    const inText = (event.target as HTMLElement).matches('.tiptap');
    if (!here && !inText) {
      return;
    }
    if (event.altKey && !event.metaKey && !event.ctrlKey) {
      const rtl = getComputedStyle(event.currentTarget).direction === 'rtl';
      const way = {
        ArrowUp: 'up',
        ArrowDown: 'down',
        // In text these go to another word.
        ...(here && { ArrowLeft: rtl ? 'after' : 'before', ArrowRight: rtl ? 'before' : 'after' }),
      }[event.key] as Way | undefined;
      if (way) {
        event.preventDefault();
        event.stopPropagation();
        // Several blocks stay where they are.
        return together ? undefined : tools.move(id, way);
      }
    }
    if (inText && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      return event.currentTarget.focus();
    }
    if (!here) {
      return;
    }
    if (event.key === 'Enter' && onEnter) {
      event.preventDefault();
      event.stopPropagation();
      onEnter();
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      event.stopPropagation();
      // Not for someone who still holds the key from the text that was here.
      if (!event.repeat) {
        tools.remove(id);
      }
    }
  }

  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- The keys come from what is inside it.
    <div
      role="group"
      tabIndex={0}
      aria-label={together ? together.label : label}
      aria-describedby={cx(errors.length > 0 && errorId, hintId)}
      data-block={id}
      data-name={id}
      onFocus={(event) => {
        event.stopPropagation();
        if (!selected) {
          tools.select({ id });
        }
        const inside = event.target !== event.currentTarget;
        letTab(event.currentTarget, inside && !bar.current?.contains(event.target));
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          letTab(event.currentTarget, false);
        }
      }}
      onKeyDown={keys}
      onPointerDown={(event) => {
        // With a mouse, anywhere that is not text. A finger scrolls the page there.
        const inside = (event.target as HTMLElement).closest(
          '[contenteditable], button, input, textarea, [popover], [data-edge]',
        );
        if (event.pointerType === 'mouse' && !inside) {
          tools.grab(event, id);
        }
      }}
      className={cx(
        'group/block scroll-my-2 rounded-[4px] outline-offset-0 hover:shadow-[0_0_0_1px_#b9a3ad]',
        // The white is for an email with a dark background.
        (selected || together) && 'shadow-[0_0_0_2px_#7a1f45,0_0_0_4px_#ffffff]!',
        errors.length > 0 && 'shadow-[0_0_0_2px_#b3310f,0_0_0_4px_#ffffff]',
        tools.dragged === id && 'opacity-40',
      )}
    >
      {selected && (
        <Toolbar
          bar={bar}
          label={text.toolsOf(label)}
          around={tools.around}
          hidden={tools.dragged === id}
          onLeave={() => (before.current?.isConnected ? before.current : tools).focus()}
        >
          {together ? (
            together.bar
          ) : (
            <>
              <Menu
                items={moves}
                trigger={(open) => (
                  <IconButton
                    {...open}
                    icon={DotsSixVerticalIcon}
                    label={text.move}
                    className="cursor-grab touch-none"
                    onPointerDown={(event) => tools.grab(event, id)}
                  />
                )}
              />
              {extra}
              {settings && (
                <IconButton
                  icon={SlidersHorizontalIcon}
                  label={text.settings}
                  onClick={openSettings}
                  // Next to the settings themselves, this is only a shortcut for the keyboard.
                  className="@4xl/desk:not-focus:sr-only"
                />
              )}
              <IconButton icon={CopyIcon} label={text.copyBlock} onClick={() => tools.copy(id)} />
            </>
          )}
          <IconButton icon={TrashIcon} label={text.remove} onClick={() => tools.remove(id)} />
          {/* Only for someone with the keyboard at the block itself. */}
          <span
            aria-hidden
            data-hint
            className="hidden items-center gap-3 px-2 py-1 text-small text-text-muted group-focus-visible/block:flex in-data-held:flex pointer-coarse:hidden!"
          >
            {onEnter && !together && (
              <span>
                <Key>Enter</Key> {enterTo}
              </span>
            )}
            {/* Without room, only a screen reader still says it. */}
            <span className="@max-lg/email:hidden">
              <bdi dir="ltr">
                <Key>{altKey}+F10</Key>
              </bdi>{' '}
              {text.toToolbar}
            </span>
          </span>
        </Toolbar>
      )}
      {inside &&
        tools.side &&
        createPortal(
          <div
            role="presentation"
            onPointerDown={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              // The first Escape closes a list that is open.
              if (event.key !== 'Escape' || tools.side?.querySelector(':popover-open')) {
                return;
              }
              tools.focus();
            }}
          >
            {together
              ? together.side
              : (settings ?? <p className="text-text-muted">{text.noSettings}</p>)}
          </div>,
          tools.side,
        )}
      {sheet &&
        createPortal(
          <Dialog
            open
            onClose={() => setSheet(false)}
            title={label}
            actions={
              <Button type="button" onClick={() => setSheet(false)}>
                {own.done}
              </Button>
            }
          >
            {settings}
          </Dialog>,
          document.body,
        )}
      {children}
      <span id={hintId} hidden>
        {onEnter && !together && `${text.pressEnter(enterTo)} `}
        {text.pressForToolbar}
      </span>
      {errors.length > 0 && (
        <p
          id={errorId}
          dir={document.documentElement.dir}
          className="v-tools px-6 pb-2 text-[13.5px] font-medium text-[#b3310f]"
        >
          {errors.join(' ')}
        </p>
      )}
    </div>
  );
}

/** Tab goes from block to block, and only stops in the block where someone is working. */
function letTab(block: HTMLElement, inside: boolean) {
  for (const element of block.querySelectorAll<HTMLElement>('.tiptap, [data-choose]')) {
    if (element.closest('[data-block]') === block) {
      element.tabIndex = inside ? 0 : -1;
    }
  }
}

/** Alt+F10 goes here, and the arrow keys go through the buttons. */
function Toolbar({
  bar,
  label,
  around,
  hidden,
  onLeave,
  children,
}: {
  bar: { current: HTMLDivElement | null };
  label: string;
  around: () => Around;
  hidden: boolean;
  onLeave: () => void;
  children: ReactNode;
}) {
  const buttons = () => [...sure(bar.current).querySelectorAll<HTMLElement>(':scope > button')];
  useLayoutEffect(() => {
    for (const button of buttons()) {
      button.tabIndex = -1;
    }
  });

  const place = useNewest(() => {
    const { current: element } = bar;
    const block = element?.closest('[data-block]');
    if (!element || !block) {
      return;
    }
    const room = around();
    const { offsetWidth: width, offsetHeight: height, style } = element;
    const to = placeBar(block.getBoundingClientRect(), { width, height }, room);
    // Someone with the keyboard in the bar keeps it.
    // eslint-disable-next-line react-hooks/immutability -- The bar goes to its place without another draw.
    style.visibility = to || element.contains(document.activeElement) ? '' : 'hidden';
    style.left = `${to ? to.left - room.middle.left : 0}px`;
    style.top = `${to ? to.top - room.middle.top : 0}px`;
  });
  // Every change of the email draws this again.
  useLayoutEffect(() => place.current());
  useEffect(() => {
    const again = () => place.current();
    const sizes = new ResizeObserver(again);
    for (const element of [sure(bar.current), sure(sure(bar.current).closest('[data-canvas]'))]) {
      sizes.observe(element);
    }
    addEventListener('scroll', again, { capture: true, passive: true });
    addEventListener('resize', again);
    return () => {
      sizes.disconnect();
      removeEventListener('scroll', again, { capture: true });
      removeEventListener('resize', again);
    };
  }, [bar, place]);

  /**
   * Pressing a button takes the focus from the block, and then the hint for the keyboard goes away. That
   * moves the buttons, so the hint stays until the click is over. Otherwise it lands next to the button.
   */
  function hold() {
    const element = sure(bar.current);
    if (!element.querySelector('[data-hint]')?.checkVisibility()) {
      return;
    }
    element.toggleAttribute('data-held', true);
    const letGo = () => setTimeout(() => element.removeAttribute('data-held'));
    addEventListener('pointerup', letGo, { once: true });
    addEventListener('pointercancel', letGo, { once: true });
  }

  return (
    <div
      ref={bar}
      role="toolbar"
      aria-label={label}
      dir={document.documentElement.dir}
      data-surface="white"
      onPointerDownCapture={hold}
      onKeyDown={(event) => {
        const all = buttons();
        const index = all.indexOf(event.target as HTMLElement);
        if (index < 0) {
          return;
        }
        const forward = getComputedStyle(sure(bar.current)).direction === 'rtl' ? -1 : 1;
        const next = {
          ArrowRight: index + forward,
          ArrowLeft: index - forward,
          Home: 0,
          End: all.length - 1,
        }[event.key];
        if (event.key === 'Escape') {
          event.stopPropagation();
          return onLeave();
        }
        if (next === undefined) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        all.at(next % all.length)?.focus();
      }}
      // A finger that holds the button to move with needs the bar to stay.
      className={cx(
        'v-tools absolute z-4 flex w-max max-w-full flex-wrap rounded-control border border-control-border bg-float p-0.5 text-start font-sans text-body text-text shadow-panel',
        hidden && 'opacity-0',
      )}
    >
      {children}
    </div>
  );
}
