import { PlusIcon } from '@phosphor-icons/react';
import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
  type ReactNode,
} from 'react';

import { Button, IconButton } from './actions.tsx';
import { afterDraw } from './after-draw.ts';
import { cx } from './base.tsx';
import { box, edge, FieldFrame, type FieldProps } from './field-frame.tsx';
import { useText } from './language.tsx';
import { Menu, type MenuGroup, type MenuItem } from './menus.tsx';
import { clearPaint, paintTags } from './merge-paint.ts';
import { openTag, rangeOf, readTags, readText, tagAt, tagOf } from './merge-tags.ts';
import type { MergeFieldName } from './merge-tags.ts';
import { sure } from './sure.ts';
import { TypedChoices } from './typed-choices.tsx';
import { useNewest } from './use-newest.ts';

/** A piece of text, or a place that is filled in for each person. */
export type TextPart =
  | { type: 'text'; text: string }
  /** `fallback` is for people of whom this is not known. */
  | { type: 'field'; field: string; fallback: string };

export interface MergeTextFieldProps extends Omit<FieldProps, 'height' | 'invalid'> {
  value: TextPart[];
  onChange: (value: TextPart[]) => void;
  /** What people can add, such as a first name. */
  fields: MergeFieldName[];
  /** For more than one line. */
  multiline?: boolean;
  /** For where there is little room: the button to add a field is only a plus. */
  compact?: boolean;
  /** For JSON or an address: every letter is as wide, and it always reads from left to right. */
  code?: boolean;
  onBlur?: () => void;
  /** Enter in a field of one line. */
  onEnter?: () => void;
  /** So `FormErrors` can go to it. */
  name?: string;
}

/** A merge tag in a text that nobody can change, with the colors of `MergeTextField`. */
export function MergeTag({ children }: { children: ReactNode }) {
  return (
    <span className="rounded-tag bg-[#fae1ea] box-decoration-clone px-0.5 text-[#7a1f45]">
      <bdi>{children}</bdi>
    </span>
  );
}

/** Text with merge tags in it, written as {{contact:first_name|there}}. */
export function MergeTextField({
  value,
  onChange,
  fields,
  multiline,
  compact,
  code,
  onBlur,
  onEnter,
  name,
  ...frame
}: MergeTextFieldProps) {
  const text = useText();
  const editor = useRef<HTMLDivElement>(null);
  /** What the editor shows now, to notice a new value from outside. */
  const shown = useRef<TextPart[]>(undefined);
  /** Where someone was typing, because the menu takes the focus away. */
  const caret = useRef<number>(undefined);
  const [news, setNews] = useState('');
  // The colors depend on which fields there are.
  const known = fields.map(({ id }) => id).join();

  // The browser changes the text itself while someone types, so React stays out of it.
  useEffect(() => {
    // A copy of what someone just typed is not new, and writing it again would move the cursor.
    const isSame = JSON.stringify(value) === JSON.stringify(shown.current);
    if (value === shown.current || isSame) {
      return;
    }
    shown.current = value;
    caret.current = undefined;
    sure(editor.current).textContent = value
      .map((part) => (part.type === 'text' ? part.text : tagOf(part.field, part.fallback)))
      .join('');
    paint();
  });
  const repaint = useNewest(paint);
  useEffect(() => repaint.current(), [known, repaint]);
  useEffect(() => {
    const element = sure(editor.current);
    return () => clearPaint(element);
  }, []);

  /** Colors the tags without a change in the text, so the cursor stays where it is. */
  function paint() {
    const read = readText(sure(editor.current));
    paintTags(
      sure(editor.current),
      readTags(read.text, fields).map(({ start, end, isKnown }) => ({
        range: rangeOf(read, start, end),
        isKnown,
      })),
    );
  }

  useEffect(() => {
    const remember = () => {
      const { anchorNode: node, anchorOffset = 0 } = getSelection() ?? {};
      if (node && editor.current?.contains(node)) {
        caret.current = readText(editor.current).indexOf(node, anchorOffset);
      }
    };
    document.addEventListener('selectionchange', remember);
    return () => document.removeEventListener('selectionchange', remember);
  }, []);

  function changed() {
    const { text } = readText(sure(editor.current));
    // An empty editor still has one line break.
    const written = text === '\n' ? '' : text;
    const value = partsOf(multiline ? written : written.replace(/\n/g, ' '), fields);
    shown.current = value;
    paint();
    onChange(value);
  }

  /** Puts a tag where someone typed {{, or else where they were last, and goes to its fallback. */
  function add(field: string, typed?: Range, given?: string) {
    const element = sure(editor.current);
    const same = value.find((part) => part.type === 'field' && part.field === field);
    const fallback = given || (same?.type === 'field' ? same.fallback : '');
    const write = () => {
      element.focus();
      const read = readText(element);
      let start = typed && read.indexOf(typed.startContainer, typed.startOffset);
      const end = typed && read.indexOf(typed.endContainer, typed.endOffset);
      // Never in another tag.
      start ??= Math.min(caret.current ?? Infinity, read.text.length);
      if (!typed) {
        start = tagAt(readTags(read.text, fields), start)?.end ?? start;
      }
      select(rangeOf(read, start, end ?? start));
      const { tag, from, to } = openTag(field, fallback);
      // The only way that Undo knows about.
      document.execCommand('insertText', false, tag);
      select(rangeOf(readText(element), start + from, start + to));
      setNews(text.added(fields.find(({ id }) => id === field)?.label ?? field));
    };
    if (typed) {
      write();
    }
    // The menu gives the focus back to its button first.
    else {
      afterDraw(write);
    }
  }

  function paste(event: ClipboardEvent) {
    if (multiline) {
      return;
    }
    event.preventDefault();
    const pasted = event.clipboardData.getData('text/plain').replace(/\s*\n\s*/g, ' ');
    // The only way that Undo knows about.
    document.execCommand('insertText', false, pasted);
  }

  const wrong = value
    .flatMap((part) => readTags(part.type === 'text' ? part.text : tagOf(part.field), fields))
    .find(({ isClosed, isKnown }) => isClosed && !isKnown);
  const error = frame.error ?? (wrong && text.unknownTag(wrong.text));

  return (
    <div className="flex w-full flex-col gap-3">
      <FieldFrame
        {...frame}
        error={error}
        aside={
          // Without any fields, such as on a landing page, there is nothing to add.
          fields.length > 0 && (
            <Menu
              align="end"
              items={fieldItems(fields, add)}
              trigger={(open) =>
                compact ? (
                  <IconButton
                    {...open}
                    type="button"
                    icon={PlusIcon}
                    label={`${text.addMergeField}: ${frame.label}`}
                    className="-my-2.5"
                  />
                ) : (
                  <Button
                    {...open}
                    type="button"
                    kind="quiet"
                    size="small"
                    icon={PlusIcon}
                    aria-label={`${text.addMergeField}: ${frame.label}`}
                    className="-my-1.5"
                  >
                    {text.addMergeField}
                  </Button>
                )
              }
            />
          )
        }
      >
        {({ id, ...field }) => (
          <div
            {...field}
            ref={editor}
            id={id}
            role="textbox"
            aria-labelledby={`${id}-label`}
            aria-multiline={multiline}
            data-name={name}
            dir={code ? 'ltr' : undefined}
            spellCheck={code ? false : undefined}
            tabIndex={0}
            contentEditable="plaintext-only"
            suppressContentEditableWarning
            onInput={changed}
            onPaste={paste}
            onBeforeInput={(event: FormEvent) => {
              const typed = (event.nativeEvent as InputEvent).data;
              if (!multiline && typed === '\n') {
                event.preventDefault();
              }
            }}
            onKeyDown={(event) => {
              if (multiline || event.key !== 'Enter') {
                return;
              }
              event.preventDefault();
              onEnter?.();
            }}
            onBlur={onBlur}
            className={cx(
              box,
              edge(error),
              'py-2 break-words whitespace-pre-wrap',
              multiline && 'min-h-32',
              code && 'font-mono',
            )}
          />
        )}
      </FieldFrame>
      <TypedChoices
        editor={() => editor.current}
        label={text.mergeFields}
        choices={fields}
        onChoose={add}
      />
      <span role="status" className="sr-only">
        {news}
      </span>
    </div>
  );
}

/**
 * The fields for in a menu. With more than one source, each has its own heading. A source with places is
 * one item, with the places behind it and then their fields: first a form, and then its questions.
 */
export function fieldItems(
  fields: MergeFieldName[],
  onSelect: (field: string) => void,
): (MenuItem | MenuGroup)[] {
  const groups = new Map<string, MenuItem[]>();
  /** By the name of the source. */
  const parts = new Map<string, Map<string, MenuItem[]>>();
  for (const { id, label, group = '', place } of fields) {
    const item = { label, onSelect: () => onSelect(id) };
    if (place) {
      const places = parts.get(group) ?? new Map<string, MenuItem[]>();
      parts.set(group, places.set(place, [...(places.get(place) ?? []), item]));
    } else {
      groups.set(group, [...(groups.get(group) ?? []), item]);
    }
  }
  // First, because nobody would find them below a long list.
  const first = [...parts].map(([label, places]) => ({
    ...{ label, items: [...places].map(([label, items]) => ({ label, items })) },
  }));
  const rest =
    groups.size + parts.size < 2
      ? [...groups.values()].flat()
      : [...groups].flatMap(([group, items]): (MenuItem | MenuGroup)[] =>
          group ? [{ group, items }] : items,
        );
  return first.length && rest.length ? [...first, 'divider', ...rest] : [...first, ...rest];
}

const select = (range: Range) => {
  const selection = sure(getSelection());
  selection.removeAllRanges();
  selection.addRange(range);
};

/** A text with its tags apart. A tag that is wrong stays text. */
function partsOf(text: string, fields: MergeFieldName[]) {
  const parts: TextPart[] = [];
  let end = 0;
  for (const tag of readTags(text, fields)) {
    if (!tag.field) {
      continue;
    }
    if (tag.start > end) {
      parts.push({ type: 'text', text: text.slice(end, tag.start) });
    }
    parts.push({ type: 'field', field: tag.field, fallback: tag.fallback });
    end = tag.end;
  }
  if (end < text.length) {
    parts.push({ type: 'text', text: text.slice(end) });
  }
  return parts;
}
