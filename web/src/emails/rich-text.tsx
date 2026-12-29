import { Extension, InputRule, Mark, Node, type Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { useEffect, useRef, type CSSProperties } from 'react';

import { useMergeFields } from '@vocator/plugin-kit/screen';
import { cx, TypedChoices, useWords } from '@vocator/ui-kit';
import { openTag, readTags, tagAt, type MergeFieldName } from '@vocator/ui-kit/merge-tags';

import { deepest, type Item, type Part } from '../../../server/src/email-content.ts';
import { sure } from '../sure.ts';
import { useNewest } from '../use-newest.ts';
import type { Piece } from './blocks.ts';
import { useEditorWords } from './in-page.ts';
import { cssColor, isColor } from './look.ts';
import { fromDoc, toDoc, toInline, type Kind, type Written } from './text-doc.ts';
import { emailWords } from './words.ts';

/** The text of a block, right in the email. Tiptap does the typing, and this turns it into lines. */

/**
 * A first name and so on is text that people can change, such as {{contact:first_name|there}}. This
 * gives it its color.
 */
const Tags = Extension.create<{
  fields: () => MergeFieldName[];
  unknown: (tag: string) => string;
}>({
  name: 'tags',
  addOptions: () => ({ fields: () => [], unknown: String }),
  addProseMirrorPlugins() {
    const { fields, unknown } = this.options;
    return [
      new Plugin({
        props: {
          decorations({ doc }) {
            const found: Decoration[] = [];
            doc.descendants((node, at) => {
              if (!node.isTextblock) {
                return;
              }
              for (const { start, end, text, isKnown } of tagsIn(node, fields())) {
                const look = isKnown
                  ? 'bg-[#fae1ea] text-[#7a1f45]'
                  : 'bg-[#fde8df] text-[#8f2400] underline decoration-wavy';
                found.push(
                  Decoration.inline(at + 1 + start, at + 1 + end, {
                    class: `rounded-[4px] box-decoration-clone ${look}`,
                    ...(!isKnown && { title: unknown(text) }),
                  }),
                );
              }
              return false;
            });
            return DecorationSet.create(doc, found);
          },
        },
      }),
    ];
  },
});

/** Everything in a paragraph that is not text counts as one letter, as in its positions. */
const tagsIn = (paragraph: ProseMirrorNode, fields: MergeFieldName[]) =>
  readTags(paragraph.textBetween(0, paragraph.content.size, '\n', '\n'), fields);

/**
 * A color of the theme by its name, so it follows the theme, or one that someone picked. The canvas
 * knows the names. Colors that come along from somewhere else are left out.
 */
const Color = Mark.create({
  name: 'color',
  // Around the others, so the line under a word gets the color as well. A link is around this.
  priority: 900,
  addAttributes: () => ({
    color: {
      parseHTML: (element: HTMLElement) => element.dataset.color,
      renderHTML: ({ color }: { color: string }) => ({
        'data-color': color,
        style: `color: ${cssColor(color)}`,
      }),
    },
  }),
  parseHTML: () => [
    { tag: 'span[data-color]', getAttrs: ({ dataset }) => isColor(dataset.color) && null },
  ],
  renderHTML: ({ HTMLAttributes }) => ['span', HTMLAttributes, 0],
});

const OneParagraph = Node.create({ name: 'doc', topNode: true, content: 'paragraph' });

/** Enter in a cell is a new line, and in a button nothing. After a heading it goes on as a text. */
const Enter = Extension.create<{ breaks: boolean; onEnter: () => boolean }>({
  name: 'enter',
  priority: 1000,
  addOptions: () => ({ breaks: false, onEnter: () => false }),
  addKeyboardShortcuts() {
    const { breaks, onEnter } = this.options;
    const press = () => (breaks ? this.editor.commands.setHardBreak() : true);
    return { Enter: () => onEnter() || press(), 'Shift-Enter': press };
  },
});

/** In a text: `- ` or `1. ` at the start of a paragraph makes a list of it. */
const StartList = Extension.create<{
  onStart: (index: number, list: { ordered?: true; start?: number }) => void;
}>({
  name: 'startList',
  addOptions: () => ({ onStart: () => {} }),
  addInputRules() {
    const { onStart } = this.options;
    const rule = (find: RegExp) =>
      new InputRule({
        find,
        handler: ({ state, match }) => {
          const { $from } = state.selection;
          if ($from.depth !== 1) {
            return null;
          }
          const index = $from.index(0);
          const number = match[1] === undefined ? undefined : Number(match[1]);
          // First the space arrives as usual, so Undo gives back what someone typed.
          setTimeout(() =>
            onStart(index, {
              ...(number !== undefined && { ordered: true }),
              ...(number !== undefined && number !== 1 && { start: number }),
            }),
          );
          return null;
        },
      });
    return [rule(/^[-*•]\s$/), rule(/^(\d{1,4})[.)]\s$/)];
  },
});

/** Enter on an empty paragraph at the end goes on after the quote. */
const LeaveQuote = Extension.create<{ onLeave: (index: number) => void }>({
  name: 'leaveQuote',
  priority: 1000,
  addOptions: () => ({ onLeave: () => {} }),
  addKeyboardShortcuts() {
    return {
      Enter: () => {
        const { selection, doc } = this.editor.state;
        const { $from, empty } = selection;
        const last = doc.childCount - 1;
        if (!empty || $from.parent.content.size || !last || $from.index(0) !== last) {
          return false;
        }
        setTimeout(() => this.options.onLeave(last));
        return true;
      },
    };
  },
});

const OneList = Node.create({ name: 'doc', topNode: true, content: 'list' });

/** Bullets or numbers are the choice of the whole block, so the look comes from around it. */
const ListNode = Node.create({
  name: 'list',
  content: 'listItem+',
  addAttributes: () => ({
    start: { default: null, parseHTML: () => null },
    reversed: { default: null, parseHTML: () => null },
  }),
  parseHTML: () => [{ tag: 'ul' }, { tag: 'ol' }],
  renderHTML: ({ HTMLAttributes }) => ['ol', HTMLAttributes, 0],
});

/** Whether an item can go further in, or back. */
export function canMove(editor: Editor, way: 'in' | 'out') {
  const { $from } = editor.state.selection;
  // The document, a list, an item and its paragraph. Every level adds a list and an item.
  const level = ($from.depth - 3) / 2;
  if (way === 'out') {
    return level > 0;
  }
  return level < deepest && $from.depth >= 3 && $from.index(-2) > 0;
}

export const moveItem = (editor: Editor, way: 'in' | 'out') =>
  canMove(editor, way) &&
  (way === 'in'
    ? editor.commands.sinkListItem('listItem')
    : editor.commands.liftListItem('listItem'));

const ItemNode = Node.create<{ onLeave: (index: number) => void }>({
  name: 'listItem',
  content: 'paragraph list*',
  defining: true,
  addOptions: () => ({ onLeave: () => {} }),
  parseHTML: () => [{ tag: 'li' }],
  renderHTML: () => ['li', 0],
  addKeyboardShortcuts() {
    const { editor } = this;
    /** Every item has one paragraph, so this counts the items. */
    const leave = () => {
      const { doc, selection } = editor.state;
      let index = -1;
      doc.nodesBetween(0, selection.from, (node) => {
        if (node.type.name === 'paragraph') {
          index++;
        }
      });
      setTimeout(() => this.options.onLeave(index));
      return true;
    };
    const back = () => {
      const { $from, empty } = editor.state.selection;
      if (!empty || $from.parentOffset) {
        return false;
      }
      if (moveItem(editor, 'out')) {
        return true;
      }
      return $from.index(-2) ? editor.commands.joinTextblockBackward() : leave();
    };
    const forward = () => {
      const { $from, empty } = editor.state.selection;
      if (!empty || $from.parentOffset < $from.parent.content.size) {
        return false;
      }
      // An empty list goes away with both keys.
      return editor.isEmpty ? leave() : editor.commands.joinTextblockForward();
    };
    return {
      Enter() {
        const { $from, empty } = editor.state.selection;
        if (!empty || $from.parent.content.size) {
          return editor.commands.splitListItem('listItem');
        }
        return moveItem(editor, 'out') || leave();
      },
      Backspace: back,
      'Mod-Backspace': back,
      'Alt-Backspace': back,
      Delete: forward,
      'Mod-Delete': forward,
      'Alt-Delete': forward,
      // Where an item cannot go further, Tab goes on as everywhere else.
      Tab: () => moveItem(editor, 'in'),
      'Shift-Tab': () => moveItem(editor, 'out'),
    };
  },
});

const off = {
  blockquote: false,
  code: false,
  codeBlock: false,
  dropcursor: false,
  gapcursor: false,
  heading: false,
  horizontalRule: false,
  trailingNode: false,
  // The whole email has one Undo.
  undoRedo: false,
} as const;

function extensions(
  kind: Kind,
  fields: () => MergeFieldName[],
  unknown: (tag: string) => string,
  onStart: (index: number, list: { ordered?: true; start?: number }) => void,
  onLeave: (index: number) => void,
  onEnter: () => boolean,
) {
  const tags = Tags.configure({ fields, unknown });
  const rich = [tags, Color];
  const link = { openOnClick: false, autolink: false, protocols: ['mailto', 'tel'] };
  const lists = {
    bulletList: false,
    orderedList: false,
    listItem: false,
    listKeymap: false,
  } as const;
  if (kind === 'text') {
    // It knows lists for when someone pastes one, and then it becomes a block of its own.
    return [StarterKit.configure({ ...off, link }), StartList.configure({ onStart }), ...rich];
  }
  if (kind === 'list') {
    return [
      StarterKit.configure({ ...off, ...lists, link, document: false }),
      OneList,
      ListNode,
      ItemNode.configure({ onLeave }),
      ...rich,
    ];
  }
  if (kind === 'quote') {
    return [
      StarterKit.configure({ ...off, ...lists, link }),
      LeaveQuote.configure({ onLeave }),
      ...rich,
    ];
  }
  if (kind === 'paragraphs') {
    return [StarterKit.configure({ ...off, ...lists, link }), ...rich];
  }
  if (kind === 'cell') {
    return [
      StarterKit.configure({ ...off, ...lists, link, document: false }),
      OneParagraph,
      Enter.configure({ breaks: true }),
      ...rich,
    ];
  }
  const plain = {
    bold: false,
    italic: false,
    underline: false,
    strike: false,
    link: false,
  } as const;
  return [
    StarterKit.configure({ ...off, ...plain, ...lists, document: false }),
    OneParagraph,
    Enter.configure({ breaks: kind !== 'button', onEnter }),
    tags,
  ];
}

export function useTextEditor({
  kind,
  written,
  label,
  hintId,
  onLines,
  onPieces,
  onStart,
  onLeave,
  onSplit,
  onEmpty,
  onPaste,
}: {
  kind: Kind;
  written: Written;
  /** What a screen reader calls it. */
  label: string;
  /** The id of a text that says how the keys work. */
  hintId?: string;
  onLines: (lines: Item[]) => void;
  /** Someone pasted a list between paragraphs. */
  onPieces?: (pieces: Piece[]) => void;
  /** Someone typed the start of a list in this paragraph. */
  onStart?: (index: number, list: { ordered?: true; start?: number }) => void;
  /** Someone wants to go on without the list or the quote here. */
  onLeave?: (index: number) => void;
  /** Someone presses Enter, with this before and after the cursor. Without it, Enter is a new line. */
  onSplit?: (before: Part[], after: Part[]) => void;
  /** Someone deletes while there is nothing, and goes on before it with Backspace, after it with Delete. */
  onEmpty?: (go: 'before' | 'after') => void;
  /** Says whether it did something with what someone pastes. */
  onPaste?: (data: DataTransfer) => boolean;
}): Editor {
  const { unknownTag } = useEditorWords(emailWords);
  const fields = useMergeFields();
  const latest = {
    ...{ fields, unknownTag, written, onLines, onPieces },
    ...{ onStart, onLeave, onSplit, onEmpty, onPaste },
  };
  const now = useNewest(latest);
  /** What the editor shows, to notice a change from outside, such as Undo. */
  const shown = useRef(JSON.stringify(written));
  const attributes = {
    role: 'textbox',
    // Tab goes from block to block. `Frame` changes this while someone types in the block.
    tabindex: '-1',
    'aria-label': label,
    'aria-multiline': String(kind !== 'button'),
    ...(hintId && { 'aria-describedby': hintId }),
    class: 'min-h-[1em] whitespace-pre-wrap break-words outline-none',
  };
  const handlePaste = (_view: unknown, { clipboardData: data }: ClipboardEvent) => {
    if (!data) {
      return false;
    }
    if (now.current.onPaste?.(data)) {
      return true;
    }
    const text = data.getData('text/plain').replaceAll('\r\n', '\n').replaceAll('\t', '    ');
    // As HTML, a browser would take spaces and empty lines away.
    if (kind !== 'preformatted' || !text) {
      return false;
    }
    return editor.commands.insertContent(toInline([{ type: 'text', text }]));
  };
  const handleKeyDown = (view: EditorView, event: KeyboardEvent) => {
    // Also with the keys for a word or a line. Shift with Delete is to cut.
    const isDelete = event.key === 'Delete' && !event.shiftKey;
    if (event.key !== 'Backspace' && !isDelete) {
      return false;
    }
    const { doc } = view.state;
    const { onEmpty } = now.current;
    if (!onEmpty || view.composing || doc.childCount > 1 || doc.firstChild?.content.size) {
      return false;
    }
    // Someone who holds the key to empty the text does not want to lose what is before it as well.
    if (!event.repeat) {
      setTimeout(() => onEmpty(isDelete ? 'after' : 'before'));
    }
    return true;
  };
  const split = () => {
    const { onSplit, fields } = now.current;
    if (!onSplit) {
      return false;
    }
    const { doc, selection } = editor.state;
    const partsOf = (from: number, to: number) => {
      const [piece] = fromDoc(doc.cut(from, to).toJSON(), fields);
      return piece && 'lines' in piece ? sure(piece.lines[0]).text : [];
    };
    const before = partsOf(0, selection.from);
    const after = partsOf(selection.to, doc.content.size);
    // The key first has to be done.
    setTimeout(() => onSplit(before, after));
    return true;
  };
  const editor: Editor = useEditor({
    extensions: extensions(
      kind,
      () => now.current.fields,
      (tag) => now.current.unknownTag(tag),
      (index, list) => now.current.onStart?.(index, list),
      (index) => now.current.onLeave?.(index),
      split,
    ),
    content: toDoc(kind, written),
    // The ones of the lists would keep a list in the text.
    enableInputRules: ['bold', 'italic', 'startList'],
    // The security headers refuse styles from a script.
    injectCSS: false,
    editorProps: { attributes, handlePaste, handleKeyDown },
    onUpdate({ editor }) {
      const pieces = fromDoc(editor.getJSON(), now.current.fields);
      if (kind === 'text' && pieces.some((piece) => 'items' in piece)) {
        // The editor goes away with this, so it first has to be ready.
        setTimeout(() => now.current.onPieces?.(pieces));
        return;
      }
      const [piece] = pieces;
      const lines = !piece ? [] : 'items' in piece ? piece.items : piece.lines;
      shown.current = JSON.stringify({ ...now.current.written, lines });
      now.current.onLines(lines);
    },
  });
  const wanted = JSON.stringify(written);
  useEffect(() => {
    if (wanted === shown.current) {
      return;
    }
    shown.current = wanted;
    const { from, to } = editor.state.selection;
    editor.commands.setContent(toDoc(kind, JSON.parse(wanted)), { emitUpdate: false });
    const end = editor.state.doc.content.size - 1;
    editor.commands.setTextSelection({ from: Math.min(from, end), to: Math.min(to, end) });
  }, [wanted, kind, editor]);
  const props = useNewest({ attributes, handlePaste, handleKeyDown });
  useEffect(() => {
    editor.setOptions({ editorProps: props.current });
  }, [label, editor, props]);
  return editor;
}

/**
 * Adds a merge tag, and goes to its text for when it is empty. Without `given`, that is the text
 * of the same field before it.
 */
export function insertField(
  editor: Editor,
  fields: MergeFieldName[],
  field: string,
  at?: { from: number; to: number },
  given?: string,
) {
  let fallback = given ?? '';
  const { doc, selection } = editor.state;
  doc.descendants((node) => {
    if (!node.isTextblock) {
      return;
    }
    for (const tag of tagsIn(node, fields)) {
      if (tag.field === field) {
        fallback ||= tag.fallback;
      }
    }
    return false;
  });
  let { from, to } = at ?? selection;
  const { $from } = selection;
  // Never in another tag.
  const around = at ? undefined : tagAt(tagsIn($from.parent, fields), $from.parentOffset);
  if (around) {
    from = to = $from.start() + around.end;
  }
  const { tag, ...inside } = openTag(field, fallback);
  const marks = doc.resolve(from).marks();
  editor
    .chain()
    .focus()
    .insertContentAt(
      { from, to },
      { type: 'text', text: tag, marks: marks.map((mark) => mark.toJSON()) },
      { updateSelection: false },
    )
    .setTextSelection({ from: from + inside.from, to: from + inside.to })
    .run();
}

/** Goes on typing at the end of a text. */
export function typeAtEnd(element?: HTMLElement | null) {
  if (!element) {
    return;
  }
  element.focus();
  getSelection()?.selectAllChildren(element);
  getSelection()?.collapseToEnd();
}

/** Where someone types. While it is empty, it says what belongs there. */
export function EditText({
  editor,
  empty,
  more,
  emptyClassName,
  className,
  style,
}: {
  editor: Editor;
  /** Shown while there is nothing. */
  empty?: string;
  /** Comes after that while someone is in the text. */
  more?: string;
  emptyClassName?: string;
  className?: string;
  style?: CSSProperties;
}) {
  const text = useWords(emailWords);
  const fields = useMergeFields();
  return (
    <div className={cx('group/text relative', className)} style={style}>
      {empty && (
        <span
          aria-hidden
          className={cx(
            'pointer-events-none absolute inset-x-0 top-0 text-(--hint,#6b6b6b)',
            emptyClassName,
          )}
        >
          {empty}
          {more && <span className="hidden group-focus-within/text:inline"> {more}</span>}
        </span>
      )}
      <EditorContent editor={editor} />
      <TypedChoices
        editor={() => editor.view.dom}
        label={text.personalFields}
        choices={fields}
        onChoose={(field, typed, fallback) => {
          const { view } = editor;
          const from = view.posAtDOM(typed.startContainer, typed.startOffset);
          const to = view.posAtDOM(typed.endContainer, typed.endOffset);
          insertField(editor, fields, field, { from, to }, fallback);
        }}
      />
    </div>
  );
}
