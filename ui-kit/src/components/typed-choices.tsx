import { useEffect, useId, useRef, useState } from 'react';

import { useText } from './language.tsx';
import { findField, rangeOf, readTags, readText, searchFields, tagAt } from './merge-tags.ts';
import type { MergeFieldName } from './merge-tags.ts';
import { sure } from './sure.ts';
import { TypedList } from './typed-list.tsx';
import { useNewest } from './use-newest.ts';

export interface TypedChoicesProps {
  /** The element where someone writes. It has to be there before this one shows. */
  editor: () => HTMLElement | null;
  /** What the list has, such as "Merge tags". */
  label: string;
  choices: MergeFieldName[];
  /**
   * `typed` is the tag so far, from its {{ to the cursor, or to its }}. The choice goes in its place.
   * `fallback` is what the tag had already after a |.
   */
  onChoose: (id: string, typed: Range, fallback?: string) => void;
}

/** The paragraph with the cursor, and the tag that someone is writing there. */
function findTyped(editor: HTMLElement) {
  const selection = getSelection();
  const node = selection?.anchorNode;
  if (!selection?.isCollapsed || !node || !editor.contains(node)) {
    return;
  }
  const element = node instanceof Element ? node : sure(node.parentElement);
  const line = element.closest('p');
  const read = readText(line && editor.contains(line) ? line : editor);
  const caret = read.indexOf(node, selection.anchorOffset);
  const tag = tagAt(readTags(read.text, []), caret);
  const name = /\{\{([\p{L}\p{M}\p{N} _:.-]{0,120})(\|?)$/u.exec(read.text.slice(0, caret));
  const typed = name && {
    words: sure(name[1]),
    /** Someone just wrote the | as well. */
    hasBar: Boolean(name[2]),
    range: rangeOf(read, name.index, tag?.end ?? caret),
    fallback: tag?.fallback.replace(/^\|/, ''),
  };
  return { read, caret, tag, typed };
}

/**
 * A list that opens when someone types {{ in a text, and gets shorter as they go on. The focus stays
 * in the text, which says which choice is active. It also has the keys to leave a tag.
 */
export function TypedChoices({ editor, label, choices, onChoose }: TypedChoicesProps) {
  const id = useId();
  const text = useText();
  const [typed, setTyped] =
    useState<NonNullable<NonNullable<ReturnType<typeof findTyped>>['typed']>>();
  const [active, setActive] = useState(0);
  /** Someone closed the list with Escape, and goes on with the same word. */
  const closed = useRef(false);
  const options = typed ? find(typed.words) : [];
  const at = Math.min(active, options.length - 1);
  const open = options.length > 0;

  function find(words: string) {
    // The same field can be in more than one place, and gives the same tag there.
    const once = new Map(
      searchFields(choices, words)
        .toReversed()
        .map((field) => [field.id, field]),
    );
    const found = [...once.values()]
      .toReversed()
      .map(({ id, label, group }) => ({ value: id, label, group }));
    // One source needs no heading of its own.
    const groups = new Set(choices.map(({ group }) => group));
    // Those of one source are together, in the order of the sources.
    return [...groups].flatMap((group) =>
      found
        .filter((option) => option.group === group)
        .map((option) => (groups.size > 1 ? option : { ...option, group: undefined })),
    );
  }

  function choose(field: string) {
    const element = editor();
    const place = element && findTyped(element)?.typed;
    setTyped(undefined);
    if (place) {
      onChoose(field, place.range, place.fallback);
    }
  }

  const now = useNewest({ editor, choices, find, choose, options, at, typed });

  useEffect(() => {
    const element = now.current.editor();
    if (!element) {
      return;
    }
    function look(wrote: boolean) {
      const next = findTyped(sure(element))?.typed;
      if (!next) {
        closed.current = false;
      }
      // Only typing opens it, and not going past a {{ that is there.
      if (!next || closed.current || (!wrote && !now.current.typed)) {
        return setTyped(undefined);
      }
      if (next.hasBar) {
        return setTyped(undefined);
      }
      if (next.words !== now.current.typed?.words) {
        const { choices, find } = now.current;
        const same = findField(choices, next.words);
        const index = find(next.words).findIndex(({ value }) => value === same);
        setActive(Math.max(0, index));
      }
      setTyped(next);
    }
    const stop = (event: Event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    function before(event: InputEvent) {
      if (event.isComposing) {
        return;
      }
      const { typed, options, at, choose } = now.current;
      // A | goes on with the choice that is marked.
      if (event.data === '|' && typed && options.length) {
        stop(event);
        return choose(sure(options[at]).value);
      }
      if (event.data !== '}') {
        return;
      }
      const found = findTyped(sure(element));
      if (!found?.tag || found.read.text[found.caret] !== '}') {
        return;
      }
      // The } is there already.
      stop(event);
      sure(getSelection()).collapse(...found.read.at(found.caret + 1));
    }
    // Some keyboards on a phone skip `before`, so this does the same after it. The editor first has
    // to read what came.
    function write(event: Event) {
      const { data } = event as InputEvent;
      const { typed, options, at, choose } = now.current;
      if (data === '|' && typed && options.length) {
        setTimeout(() => choose(sure(options[at]).value));
      }
      if (data === '}') {
        setTimeout(dropBraces);
      }
      look(true);
    }
    /** Takes away the }} that were there already, after someone typed them. */
    function dropBraces() {
      const found = findTyped(sure(element));
      if (!found) {
        return;
      }
      const { read, caret } = found;
      const before = /\{\{[^{}\n]*(\}{1,2})$/.exec(read.text.slice(0, caret));
      const after = sure(/^\}*/.exec(read.text.slice(caret)))[0].length;
      const extra = before ? Math.min(after, sure(before[1]).length + after - 2) : 0;
      if (extra <= 0) {
        return;
      }
      const selection = sure(getSelection());
      selection.removeAllRanges();
      selection.addRange(rangeOf(read, caret, caret + extra));
      document.execCommand('delete');
    }
    const move = () => now.current.typed && look(false);
    const leave = () => setTyped(undefined);
    /**
     * The keys of the list. These come before the editor itself, which has its own Enter and arrow
     * keys.
     */
    function press(event: KeyboardEvent) {
      if (event.isComposing) {
        return;
      }
      if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) {
        return;
      }
      const { options, at, typed, choose } = now.current;
      const { key } = event;
      if (!typed || !options.length) {
        if (key !== 'Enter' && key !== 'Tab') {
          return;
        }
        const found = findTyped(sure(element));
        if (!found?.tag) {
          return;
        }
        stop(event);
        return sure(getSelection()).collapse(...found.read.at(found.tag.end));
      }
      const last = options.length - 1;
      if (key === 'Tab') {
        return leave();
      }
      if (!['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(key)) {
        return;
      }
      stop(event);
      if (key === 'ArrowDown') {
        setActive(at === last ? 0 : at + 1);
      }
      if (key === 'ArrowUp') {
        setActive(at ? at - 1 : last);
      }
      if (key === 'Enter') {
        choose(sure(options[at]).value);
      }
      if (key === 'Escape') {
        closed.current = true;
        leave();
      }
    }
    element.addEventListener('beforeinput', before, true);
    element.addEventListener('input', write);
    element.addEventListener('keydown', press, true);
    element.addEventListener('blur', leave);
    document.addEventListener('selectionchange', move);
    return () => {
      element.removeEventListener('beforeinput', before, true);
      element.removeEventListener('input', write);
      element.removeEventListener('keydown', press, true);
      element.removeEventListener('blur', leave);
      document.removeEventListener('selectionchange', move);
    };
  }, [now]);

  return (
    <>
      {open && (
        <TypedList
          {...{ id, editor, label, options }}
          at={sure(typed).range}
          active={at}
          onActive={setActive}
          onChoose={choose}
          note={text.typeBar}
        />
      )}
      {open && (
        <span role="status" className="sr-only">
          {text.typeBar}
        </span>
      )}
    </>
  );
}
