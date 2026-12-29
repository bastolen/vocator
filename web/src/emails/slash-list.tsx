import type { Editor } from '@tiptap/core';
import { useEffect, useId, useRef, useState } from 'react';

import { TypedList, useWords, type Option } from '@vocator/ui-kit';

import { sure } from '../sure.ts';
import { useNewest } from '../use-newest.ts';
import { matches } from './find.ts';
import { emailWords } from './words.ts';

/** Something that can come in the place of a paragraph. */
export interface Choice extends Option {
  /** Also finds it, but does not show. */
  also?: string;
}

/** What someone wrote after the / in a paragraph with nothing else, and which paragraph that is. */
function findSlash({ state, view }: Editor) {
  const { $from, empty } = state.selection;
  const { parent } = $from;
  if (!empty || $from.depth !== 1 || $from.parentOffset !== parent.content.size) {
    return;
  }
  const words = /^\/(|[^\s/][^\n/]{0,40})$/.exec(
    parent.textBetween(0, parent.content.size, '\n'),
  )?.[1];
  if (words === undefined) {
    return;
  }
  const at = document.createRange();
  const { node, offset } = view.domAtPos($from.start());
  at.setStart(node, offset);
  at.setEnd(node, offset);
  at.selectNodeContents(view.nodeDOM($from.before()) ?? node);
  return { words, at, index: $from.index(0) };
}

/** What someone finds. The names that start with it come first. */
export function findChoices(choices: Choice[], words: string): Choice[] {
  if (!words.trim()) {
    return choices;
  }
  const starts = ({ label }: Choice) =>
    Number(!label.toLowerCase().startsWith(words.trim().toLowerCase()));
  return (
    choices
      .filter(({ label, also = '' }) => matches(words.trim(), label, also))
      .toSorted((a, b) => starts(a) - starts(b))
      // In another order, the groups would be there more than once.
      .map(({ group: _, ...choice }) => choice)
  );
}

/** The blocks and patterns that someone can add with / in an empty paragraph. */
export function SlashList({
  editor,
  choices,
  onChoose,
}: {
  editor: Editor;
  /** Only asked for while the list is open. */
  choices: () => Choice[];
  onChoose: (value: string, index: number) => void;
}) {
  const id = useId();
  const text = useWords(emailWords);
  const [typed, setTyped] = useState<ReturnType<typeof findSlash>>();
  const [active, setActive] = useState(0);
  /** Someone closed the list with Escape, and goes on with the same words. */
  const closed = useRef(false);
  const options = typed ? findChoices(choices(), typed.words) : [];
  const at = Math.min(active, options.length - 1);
  const choose = (value: string) => {
    setTyped(undefined);
    if (typed) {
      onChoose(value, typed.index);
    }
  };
  const now = useNewest({ options, at, typed, choose });

  useEffect(() => {
    function look(wrote: boolean) {
      const next = findSlash(editor);
      if (!next) {
        closed.current = false;
      }
      // Only typing opens it, and not going past a / that is there.
      if (!next || closed.current || (!wrote && !now.current.typed)) {
        return setTyped(undefined);
      }
      if (next.words !== now.current.typed?.words) {
        setActive(0);
      }
      setTyped(next);
    }
    const write = () => look(true);
    const move = () => now.current.typed && look(false);
    const leave = () => setTyped(undefined);
    // Before the editor itself, which has its own Enter and arrow keys.
    function press(event: KeyboardEvent) {
      const { options, at, typed, choose } = now.current;
      if (!typed || !options.length || event.isComposing) {
        return;
      }
      if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) {
        return;
      }
      const last = options.length - 1;
      const act = {
        ArrowDown: () => setActive(at === last ? 0 : at + 1),
        ArrowUp: () => setActive(at ? at - 1 : last),
        Enter: () => choose(sure(options[at]).value),
        Escape() {
          closed.current = true;
          leave();
        },
      }[event.key];
      if (!act) {
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      act();
    }
    const element = editor.view.dom;
    editor.on('update', write);
    editor.on('selectionUpdate', move);
    editor.on('blur', leave);
    element.addEventListener('keydown', press, true);
    return () => {
      editor.off('update', write);
      editor.off('selectionUpdate', move);
      editor.off('blur', leave);
      element.removeEventListener('keydown', press, true);
    };
  }, [editor, now]);

  if (!typed || !options.length) {
    return;
  }
  return (
    <TypedList
      {...{ id, options }}
      editor={() => editor.view.dom}
      label={text.addBlock}
      at={typed.at}
      active={at}
      onActive={setActive}
      onChoose={choose}
    />
  );
}
