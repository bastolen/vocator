import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowLineDownIcon,
  ArrowLineRightIcon,
  ArrowRightIcon,
  ArrowsVerticalIcon,
  ArrowUpIcon,
  BoundingBoxIcon,
  CaretCircleDownIcon,
  ChatTextIcon,
  CodeSimpleIcon,
  ColumnsIcon,
  CursorClickIcon,
  ImageIcon,
  ImagesIcon,
  LinkIcon,
  ListBulletsIcon,
  ListIcon,
  ListNumbersIcon,
  MinusIcon,
  MonitorPlayIcon,
  PanoramaIcon,
  PuzzlePieceIcon,
  QuotesIcon,
  SelectionSlashIcon,
  ShareNetworkIcon,
  SquaresFourIcon,
  SwapIcon,
  TableIcon,
  TextboxIcon,
  TextAaIcon,
  TextBIcon,
  TextHFiveIcon,
  TextHFourIcon,
  TextHOneIcon,
  TextHSixIcon,
  TextHThreeIcon,
  TextHTwoIcon,
  TextIndentIcon,
  TextItalicIcon,
  TextStrikethroughIcon,
  TextUnderlineIcon,
  PaletteIcon,
  TextOutdentIcon,
  TextTIcon,
  UserIcon,
} from '@phosphor-icons/react';
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

import { useMergeFields } from '@vocator/plugin-kit/screen';
import {
  Button,
  ColorChoices,
  cx,
  Field,
  IconButton,
  fieldItems,
  Menu,
  NumberField,
  Popover,
  Segmented,
  SelectField,
  Stack,
  Switch,
  useLanguage,
  useWords,
  type MenuItem,
} from '@vocator/ui-kit';

import {
  firstNumber,
  linkProblem,
  layouts,
  startOf,
  type Block,
  type Columns,
  type HeadingLevel,
  type Leaf,
  type List,
} from '../../../server/src/email-content.ts';
import {
  colourOf,
  ownLook,
  resolve,
  type EmailStyle,
  type Final,
  type Group,
  type Style,
  type Styled,
} from '../../../server/src/email-style.ts';
import { isMac, withMod } from '../device.ts';
import { BlockFrame, keepFocus, type FrameTools, type Way } from '../editor/block-frame.tsx';
import { PatternBlock } from '../patterns/pattern-block.tsx';
import type { Inside } from '../patterns/use-patterns.ts';
import { patternWords } from '../patterns/words.ts';
import {
  closest,
  find,
  inOrder,
  isGroup,
  partsOf,
  fromPieces,
  kindOf,
  leaveList,
  leaveQuote,
  setWidths,
  splitHeading,
  startList,
  step,
  turnInto,
  widthsOf,
  written,
} from './blocks.ts';
import { CoverBlock } from './cover.tsx';
import { DetailsBlock } from './details-block.tsx';
import { newId } from './draft.ts';
import { FormPlaceBlock } from './form.tsx';
import { GalleryBlock } from './gallery.tsx';
import { GroupBlock } from './group.tsx';
import { ImageBlock } from './image.tsx';
import { LinkField } from './link-field.tsx';
import { complete } from './link-parts.ts';
import { boxCss, classesOf, groupsOf, mergeStyle, textCss, type Look } from './look.ts';
import { MenuBlock } from './menu.tsx';
import { PluginBlock } from './plugin-block.tsx';
import { useNameOfKind } from './plugin-blocks.tsx';
import { PreformattedBlock } from './preformatted.tsx';
import {
  canMove,
  EditText,
  insertField,
  moveItem,
  typeAtEnd,
  useTextEditor,
} from './rich-text.tsx';
import { SlashList, type Choice } from './slash-list.tsx';
import { SocialBlock } from './social.tsx';
import { SpacerBlock } from './spacer.tsx';
import { behindOf, hardToRead, hasStyle, StylePanel, useThemeColors } from './style-panel.tsx';
import { styleWords } from './style-words.ts';
import { TableBlock } from './table.tsx';
import type { Written as Words } from './text-doc.ts';
import { VideoBlock } from './video.tsx';
import { emailWords } from './words.ts';

export const blockIcons = {
  heading: TextAaIcon,
  text: TextTIcon,
  list: ListBulletsIcon,
  quote: QuotesIcon,
  pullQuote: ChatTextIcon,
  button: CursorClickIcon,
  table: TableIcon,
  details: CaretCircleDownIcon,
  preformatted: CodeSimpleIcon,
  social: ShareNetworkIcon,
  menu: ListIcon,
  form: TextboxIcon,
  columns: ColumnsIcon,
  line: MinusIcon,
  spacer: ArrowsVerticalIcon,
  section: BoundingBoxIcon,
  pattern: SquaresFourIcon,
  image: ImageIcon,
  gallery: ImagesIcon,
  cover: PanoramaIcon,
  video: MonitorPlayIcon,
  plugin: PuzzlePieceIcon,
};

/** What every block can do, from the editor around it. */
export interface Tools extends FrameTools {
  blocks: Block[];
  /**
   * `what` is what changed. The same again within a moment is one step for Undo. Empty makes it a
   * step of its own.
   */
  change: (block: Block, what?: string) => void;
  /** The theme of the email, and what someone chose for the whole email. */
  look: Look;
  email?: EmailStyle;
  /** Puts other blocks in the place of one, and goes on writing in the block with the id `at`. */
  swap: (id: string, next: Leaf[], at: string, caret?: 'end') => void;
  /** Puts a block in a new group. */
  group: (id: string) => void;
  ungroup: (id: string) => void;
  /** What is in the synced patterns, and nothing for one that is gone. */
  patterns: ReadonlyMap<string, Inside | undefined>;
  /** Puts normal blocks in the place of a synced pattern. */
  detach: (id: string) => void;
  /** The blocks that someone selected together. Empty for one block. */
  several: ReadonlySet<string>;
  /** Makes a pattern of what is selected, for whoever may do that. */
  createPattern?: () => void;
  /** Takes away a block without text, and goes on typing in the text before or after it. */
  removeEmpty: (id: string, go: 'before' | 'after') => void;
  /** What can come in the place of a paragraph. */
  choices: (id: string) => Choice[];
  /** Puts one of those in the place of the paragraph at `index`. */
  putAt: (id: string, index: number, value: string) => void;
  /** How the email reads. */
  direction: 'ltr' | 'rtl';
  /** How far the pictures are that someone pasted or dropped, by the id of their block. */
  uploads: ReadonlyMap<string, number>;
  /** The button that adds a block to an empty column or group. */
  adder: (row: string, column?: number) => ReactNode;
}

/** How a block looks, with what its groups, the email and the theme give it. */
export const finalOf = (block: Block, { blocks, look, email }: Tools): Final =>
  resolve(look, email, groupsOf(blocks, { id: block.id }), block);

/** The settings for the look of a block, or of the column that is selected in it. */
function LookSettings({ block, tools }: { block: Block; tools: Tools }) {
  const { blocks, look, email, direction, selected } = tools;
  const { id } = block;
  const column = block.type === 'columns' ? selected?.column : undefined;
  const own = column === undefined ? undefined : (block as Columns).columns[column];
  const groups: Group[] = groupsOf(blocks, { id, column });
  const styled: Styled = own ? { type: 'column', style: own.style } : block;
  function change(change: Partial<Style>, what: string) {
    const typing = `${id} ${column ?? ''} ${what}`;
    if (own && block.type === 'columns') {
      const columns = block.columns.map((one) =>
        one === own ? { ...one, style: mergeStyle(one.style, change) } : one,
      );
      return tools.change({ ...block, columns }, typing);
    }
    // For these, the align was there before there was a style.
    if ('align' in change && !['columns', 'section', 'list'].includes(block.type)) {
      const { align, ...rest } = change;
      const style = mergeStyle(block.style, { ...rest, align: undefined });
      return tools.change({ ...block, align, style } as Block, typing);
    }
    tools.change({ ...block, style: mergeStyle(block.style, change) } as Block, typing);
  }
  return (
    <StylePanel
      key={`${id} ${column}`}
      id={`${id} ${column}`}
      {...{ styled, look, email, groups, direction }}
      onChange={change}
    />
  );
}

/** Everything around a block: its frame, its toolbar and the keys. */
export function Frame({
  block,
  label,
  tools,
  extra,
  settings,
  children,
  onEnter,
  enterTo = 'type',
}: {
  block: Block;
  label: string;
  tools: Tools;
  /** Buttons for text. */
  extra?: ReactNode;
  settings?: ReactNode;
  children: ReactNode;
  /** Goes into the block from the keyboard. */
  onEnter?: () => void;
  /** What that is for, to say so. */
  enterTo?: keyof (typeof emailWords)['en']['enterTo'];
}) {
  const text = useWords(emailWords);
  const inside = tools.selected?.id === block.id;
  const together = tools.several.has(block.id);
  const { number } = useLanguage();
  const ofPattern = useWords(patternWords);
  const { id } = block;
  const inColumn = block.type === 'columns' && inside && tools.selected?.column !== undefined;
  const all = (settings || hasStyle(block)) && (
    <Stack>
      {!inColumn && settings}
      {block.type !== 'pattern' && <LookSettings block={block} tools={tools} />}
    </Stack>
  );

  const place = find(tools.blocks, id)?.place;
  const typeAt = (id?: string) => id && find(tools.blocks, id)?.block.type;
  const into = step(tools.blocks, id, 'in');
  const ways: [Way, string, typeof ArrowUpIcon][] = [
    ['up', text.up, ArrowUpIcon],
    ['down', text.down, ArrowDownIcon],
    ['before', text.columnBefore, ArrowLeftIcon],
    ['after', text.columnAfter, ArrowRightIcon],
    [
      'out',
      place?.row === undefined || place.column !== undefined
        ? text.outOfColumns
        : typeAt(place.row) === 'cover'
          ? text.outOfCover
          : text.outOfGroup,
      ArrowLineDownIcon,
    ],
  ];
  if (into) {
    const label = typeAt(into.row) === 'cover' ? text.intoCover : text.intoGroup;
    ways.push(['in', label, ArrowLineRightIcon]);
  }
  const moves: MenuItem[] = ways.map(([way, label, icon]) => ({
    label,
    icon,
    disabled: !step(tools.blocks, id, way),
    onSelect: () => tools.move(id, way),
  }));
  if (isGroup(block)) {
    const onSelect = () => tools.ungroup(id);
    if (block.blocks.length) {
      moves.push({ label: text.ungroup, icon: SelectionSlashIcon, onSelect });
    }
  } else if (place?.row === undefined && block.type !== 'pattern') {
    const onSelect = () => tools.group(id);
    moves.push({ label: text.putInGroup, icon: BoundingBoxIcon, onSelect });
  }

  if (tools.createPattern) {
    moves.push('divider');
    moves.push({ label: ofPattern.create, icon: SquaresFourIcon, onSelect: tools.createPattern });
  }

  return (
    <BlockFrame
      {...{ id, label, tools, moves, extra, onEnter }}
      settings={all || undefined}
      enterTo={text.enterTo[enterTo]}
      together={
        together
          ? {
              label: ofPattern.isSelected(label),
              bar: (
                <>
                  <span className="self-center px-2 text-small font-semibold">
                    {ofPattern.several(number(tools.several.size))}
                  </span>
                  {tools.createPattern && (
                    <IconButton
                      icon={SquaresFourIcon}
                      label={ofPattern.create}
                      onClick={tools.createPattern}
                    />
                  )}
                </>
              ),
              side: <p className="text-text-muted">{ofPattern.severalText}</p>,
            }
          : undefined
      }
    >
      {children}
    </BlockFrame>
  );
}

/** Bold, italic and so on, and a link. What only some texts have comes between them. */
export function FormatButtons({ editor, children }: { editor: Editor; children?: ReactNode }) {
  const text = useWords(emailWords);
  const on = useEditorState({
    editor,
    selector: ({ editor }) => ({
      bold: editor.isActive('bold'),
      italic: editor.isActive('italic'),
      underline: editor.isActive('underline'),
      strike: editor.isActive('strike'),
      link: editor.getAttributes('link').href as string | undefined,
      empty: editor.state.selection.empty,
    }),
  });
  const chain = () => editor.chain().focus();
  const linkButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const { dom } = editor.view;
    const press = (event: globalThis.KeyboardEvent) => {
      const mod = isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey;
      if (!mod || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'k') {
        return;
      }
      event.preventDefault();
      linkButton.current?.click();
    };
    dom.addEventListener('keydown', press);
    return () => dom.removeEventListener('keydown', press);
  }, [editor]);
  const button = (
    label: string,
    icon: typeof TextBIcon,
    keys: ReturnType<typeof withMod>,
    active: boolean,
    press: () => void,
  ) => (
    <IconButton
      {...keys}
      icon={icon}
      label={label}
      aria-pressed={active}
      onMouseDown={keepFocus}
      onClick={press}
      className={active ? 'bg-surface-strong text-link' : undefined}
    />
  );
  return (
    <>
      {button(text.bold, TextBIcon, withMod('B'), on.bold, () => chain().toggleBold().run())}
      {button(text.italic, TextItalicIcon, withMod('I'), on.italic, () =>
        chain().toggleItalic().run(),
      )}
      {button(text.underline, TextUnderlineIcon, withMod('U'), on.underline, () =>
        chain().toggleUnderline().run(),
      )}
      {button(text.strike, TextStrikethroughIcon, withMod('S', true), on.strike, () =>
        chain().toggleStrike().run(),
      )}
      {children}
      <Popover
        label={text.linkInText}
        toField
        trigger={(open) => (
          <IconButton
            {...open}
            {...withMod('K')}
            ref={linkButton}
            icon={LinkIcon}
            label={text.linkInText}
            aria-pressed={on.link !== undefined}
            className={on.link !== undefined ? 'bg-surface-strong text-link' : undefined}
          />
        )}
      >
        <LinkForm key={`${on.link}`} editor={editor} link={on.link} empty={on.empty} />
      </Popover>
    </>
  );
}

/** Formatting, links, merge tags and the levels of a list. */
export function TextButtons({
  editor,
  block,
  tools,
  rich,
  list,
}: {
  editor: Editor;
  block: Block;
  tools: Tools;
  /** Whether it can have formatting and links. */
  rich: boolean;
  list: boolean;
}) {
  const text = useWords(emailWords);
  const on = useEditorState({
    editor,
    selector: ({ editor }) => ({
      color: rich ? (editor.getAttributes('color').color as string | undefined) : undefined,
      in: list && canMove(editor, 'in'),
      out: list && canMove(editor, 'out'),
    }),
  });
  const fields = useMergeFields();
  function add(field: string) {
    // The menu gives the focus back to its button first.
    requestAnimationFrame(() => insertField(editor, fields, field));
  }
  return (
    <>
      {rich && (
        <FormatButtons editor={editor}>
          <TextColor {...{ editor, block, tools }} color={on.color} />
          {list &&
            (['out', 'in'] as const).map((way) => (
              <IconButton
                key={way}
                icon={way === 'in' ? TextIndentIcon : TextOutdentIcon}
                mirror
                label={way === 'in' ? text.indent : text.outdent}
                disabled={!on[way]}
                onMouseDown={keepFocus}
                onClick={() => moveItem(editor, way)}
              />
            ))}
        </FormatButtons>
      )}
      {fields.length > 0 && (
        <Menu
          items={fieldItems(fields, add)}
          trigger={(open) => <IconButton {...open} icon={UserIcon} label={text.addField} />}
        />
      )}
    </>
  );
}

/** A color for the selected words, or for what someone types next. */
function TextColor({
  editor,
  block,
  tools,
  color,
}: {
  editor: Editor;
  block: Block;
  tools: Tools;
  color?: string;
}) {
  const text = useWords(emailWords);
  const ofStyle = useWords(styleWords);
  const inside = useRef<HTMLDivElement>(null);
  const { look, email, blocks } = tools;
  const colors = useThemeColors(look);
  const final = finalOf(block, tools);
  const value = colourOf(look, color);
  const behind = behindOf(look, email, groupsOf(blocks, { id: block.id }), block, final);
  const warning = value !== undefined && hardToRead(value, behind, final);
  return (
    <Popover
      label={text.textColor}
      // What someone types next has the color, so they go on in the text.
      onClose={() => {
        const { activeElement: at } = document;
        const isHere = at === document.body || at?.closest('[role=toolbar]');
        if (isHere && !editor.isDestroyed) {
          editor.commands.focus();
        }
      }}
      trigger={(open) => (
        <IconButton
          {...open}
          icon={PaletteIcon}
          label={text.textColor}
          aria-pressed={color !== undefined}
          className={color === undefined ? undefined : 'bg-surface-strong text-link'}
        />
      )}
    >
      <div ref={inside} className="flex flex-col gap-3">
        <ColorChoices
          colors={colors}
          value={color}
          color={value ?? final.color}
          warning={warning && ofStyle.hardToRead}
          // Without the focus, so the panel stays open.
          onChange={(color) => editor.chain().setMark('color', { color }).run()}
        />
        <Button
          disabled={color === undefined}
          type="button"
          size="small"
          kind="second"
          className="self-start"
          onClick={() => {
            inside.current?.closest<HTMLElement>('[popover]')?.hidePopover();
            const chain = editor.chain().focus();
            // Without a selection, it is about all the words with this color.
            if (editor.state.selection.empty) {
              chain.extendMarkRange('color');
            }
            chain.unsetMark('color').run();
          }}
        >
          {text.removeColor}
        </Button>
      </div>
    </Popover>
  );
}

/** What an address is called in the text: without the start, and without its merge tags. */
const shortLink = (href: string) => {
  const [start] = href.split('{{', 1);
  return start === href ? href.replace(/^(mailto|tel):/, '') : start!.replace(/[?#&][^?#&]*$/, '');
};

function LinkForm({ editor, link, empty }: { editor: Editor; link?: string; empty: boolean }) {
  const text = useWords(emailWords);
  const [typed, setTyped] = useState(link ?? '');
  const [wrong, setWrong] = useState<ReturnType<typeof linkProblem>>();
  const field = useRef<HTMLDivElement>(null);
  const close = () => field.current?.closest<HTMLElement>('[popover]')?.hidePopover();
  function save() {
    const href = complete(typed);
    const problem = linkProblem(href);
    if (problem) {
      return setWrong(problem);
    }
    close();
    const chain = editor.chain().focus().extendMarkRange('link');
    // Without a selection, the address itself becomes the text.
    if (empty && link === undefined) {
      const marks = [{ type: 'link', attrs: { href } }];
      chain.insertContent({ type: 'text', text: shortLink(href), marks }).run();
    } else {
      chain.setLink({ href }).run();
    }
  }
  return (
    <div ref={field}>
      <Stack>
        <LinkField
          label={text.linkTo}
          hint={text.linkHint}
          error={wrong && text.wrongLink(wrong)}
          value={typed}
          onChange={setTyped}
          onEnter={save}
        />
        <div className="flex gap-2">
          <Button type="button" size="small" onClick={save}>
            {text.saveLink}
          </Button>
          {link !== undefined && (
            <Button
              type="button"
              size="small"
              kind="second"
              onClick={() => {
                close();
                editor.chain().focus().extendMarkRange('link').unsetLink().run();
              }}
            >
              {text.removeLink}
            </Button>
          )}
        </div>
      </Stack>
    </div>
  );
}

type Written = Extract<Leaf, { type: 'heading' | 'text' | 'list' | 'quote' | 'button' }>;

function wordsOf(block: Written): Words {
  if (block.type === 'text' || block.type === 'quote') {
    return { lines: block.lines };
  }
  if (block.type !== 'list') {
    return { lines: [{ text: block.text }] };
  }
  // Bullets have no first number.
  const { items, start, reversed } = block;
  return block.ordered ? { lines: items, start, reversed } : { lines: items };
}

export const headingIcons = [
  TextHOneIcon,
  TextHTwoIcon,
  TextHThreeIcon,
  TextHFourIcon,
  TextHFiveIcon,
  TextHSixIcon,
];

/** A setting with a row of buttons. Left stays left, also when Vocator reads from right to left. */
export function Buttons({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span aria-hidden className="text-[13.5px] leading-[18px] font-semibold">
        {label}
      </span>
      <div dir="ltr" className="rtl:text-end">
        {children}
      </div>
    </div>
  );
}

const usualColor = colourOf(ownLook, ownLook.style.color);
const listLook = '[&_li]:mb-1 [&_ol]:ps-6 [&_ol_ol]:mt-1';
const numbers = '[&_ol]:list-decimal';
/** What browsers and email programs draw by themselves. */
const bullets = '[&_ol]:list-disc [&_ol_ol]:list-[circle] [&_ol_ol_ol]:list-[square]';

function ListSettings({ list, onChange }: { list: List; onChange: (list: List) => void }) {
  const text = useWords(emailWords);
  const [typed, setTyped] = useState<string>();
  const { least, most } = firstNumber;
  const fits = (typed: string) =>
    /^\d+$/.test(typed) && Number(typed) >= least && Number(typed) <= most;
  /** What nobody chose is not kept. */
  function change({ ordered, start, reversed }: Pick<List, 'ordered' | 'start' | 'reversed'>) {
    const { id, type, items } = list;
    onChange({
      ...{ id, type, items },
      ...(ordered && { ordered }),
      ...(start !== undefined && { start }),
      ...(reversed && { reversed }),
    });
  }
  return (
    <>
      <Segmented
        label={text.listKind}
        value={list.ordered ? 'numbers' : 'bullets'}
        onChange={(kind) => change({ ...list, ordered: kind === 'numbers' || undefined })}
        options={[
          { value: 'bullets', label: text.bullets },
          { value: 'numbers', label: text.numbers },
        ]}
      />
      {list.ordered && (
        <>
          <div onBlur={() => setTyped(undefined)}>
            <NumberField
              label={text.startAt}
              min={least}
              max={most}
              value={typed ?? startOf(list)}
              error={typed && !fits(typed) ? text.badStart : undefined}
              onChange={({ target }) => {
                setTyped(target.value);
                if (!target.value) {
                  change({ ...list, start: undefined });
                } else if (fits(target.value)) {
                  change({ ...list, start: Number(target.value) });
                }
              }}
            />
          </div>
          <Switch
            label={text.countDown}
            on={!!list.reversed}
            onChange={(on) => change({ ...list, reversed: on || undefined })}
          />
        </>
      )}
      <p id={`${list.id}-keys`} className="text-small text-text-muted">
        {text.listKeys}
      </p>
    </>
  );
}

/** The same choice as in the settings. */
function ListKind({ list, tools }: { list: List; tools: Tools }) {
  const text = useWords(emailWords);
  return ([undefined, true] as const).map((ordered) => (
    <IconButton
      key={String(ordered)}
      icon={ordered ? ListNumbersIcon : ListBulletsIcon}
      label={ordered ? text.numbers : text.bullets}
      aria-pressed={list.ordered === ordered}
      className={list.ordered === ordered ? 'bg-surface-strong text-link' : undefined}
      onMouseDown={keepFocus}
      onClick={() => {
        // Its own step for Undo, also right after typing.
        if (list.ordered !== ordered) {
          tools.swap(list.id, [withKind(list, ordered)], list.id);
        }
      }}
    />
  ));
}

function withKind({ ordered: _, ...list }: List, ordered?: true): List {
  return { ...list, ...(ordered && { ordered }) };
}

function TurnInto({
  block,
  tools,
}: {
  block: Extract<Written, { type: (typeof written)[number] }>;
  tools: Tools;
}) {
  const text = useWords(emailWords);
  return (
    <Menu
      items={written
        .filter((type) => type !== block.type)
        .map((type) => ({
          label: text.kinds[type],
          icon: blockIcons[type],
          // The menu gives the focus back to its button first.
          onSelect: () =>
            requestAnimationFrame(() =>
              tools.swap(block.id, [turnInto(block, type, tools.blocks)], block.id, 'end'),
            ),
        }))}
      trigger={(open) => <IconButton {...open} icon={SwapIcon} label={text.turnInto} />}
    />
  );
}

/** A block that someone types in, such as a heading, a text, a list, a quote or a button. */
function WrittenBlock({ block, label, tools }: { block: Written; label: string; tools: Tools }) {
  const text = useWords(emailWords);
  const { type } = block;
  // Tiptap can call this after a change from elsewhere, so it needs the newest block.
  const now = useRef(block);
  now.current = block;
  const editor = useTextEditor({
    kind: type,
    written: wordsOf(block),
    label,
    hintId: type === 'list' ? `${block.id}-keys` : undefined,
    onLines(lines) {
      const block = now.current;
      if (block.type === 'text' || block.type === 'quote') {
        tools.change({ ...block, lines });
      } else if (block.type === 'list') {
        tools.change({ ...block, items: lines });
      } else {
        tools.change({ ...block, text: lines[0]?.text ?? [] });
      }
    },
    onPieces(pieces) {
      if (now.current.type !== 'text') {
        return;
      }
      const next = fromPieces(now.current, pieces, newId);
      tools.swap(block.id, next, next.at(-1)!.id, 'end');
    },
    onStart(index, list) {
      if (now.current.type !== 'text' || !now.current.lines[index]) {
        return;
      }
      const { blocks, at } = startList(now.current, index, list, newId);
      tools.swap(block.id, blocks, at);
    },
    onLeave(index) {
      if (now.current.type === 'quote') {
        const { blocks, at } = leaveQuote(now.current, newId);
        return tools.swap(block.id, blocks, at);
      }
      if (now.current.type !== 'list' || !now.current.items[index]) {
        return;
      }
      const { blocks, at } = leaveList(now.current, index, newId);
      tools.swap(block.id, blocks, at);
    },
    onSplit:
      type === 'heading'
        ? (before, after) => {
            if (now.current.type !== 'heading') {
              return;
            }
            const { blocks, at } = splitHeading(now.current, before, after, newId);
            tools.swap(block.id, blocks, at);
          }
        : undefined,
    onEmpty: (go) => tools.removeEmpty(block.id, go),
  });
  const pull = kindOf(block) === 'pullQuote';
  const final = finalOf(block, tools);
  const parts = partsOf(block);
  const settings = (
    <>
      {type === 'button' && (
        <LinkField
          label={text.link}
          hint={text.linkHint}
          value={block.link}
          onChange={(link) => tools.change({ ...block, link })}
        />
      )}
      {type === 'heading' && (
        <Buttons label={text.headingLevel}>
          <Segmented
            iconsOnly
            label={text.headingLevel}
            value={`${block.level ?? 1}`}
            onChange={(level) => tools.change({ ...block, level: Number(level) as HeadingLevel })}
            options={headingIcons.map((icon, index) => ({
              value: `${index + 1}`,
              label: text.heading(index + 1),
              icon,
            }))}
          />
        </Buttons>
      )}
      {block.type === 'list' && <ListSettings list={block} onChange={tools.change} />}
      {block.type === 'quote' && (
        <>
          <Segmented
            label={text.quoteLook}
            value={pull ? 'pull' : 'normal'}
            onChange={(look) => {
              const { look: _, ...rest } = block;
              tools.change({ ...rest, ...(look === 'pull' && { look }) });
            }}
            options={[
              { value: 'normal', label: text.kinds.quote },
              { value: 'pull', label: text.kinds.pullQuote },
            ]}
          />
          <Field
            label={text.quoteBy}
            hint={text.quoteByHint}
            autoComplete="off"
            maxLength={200}
            value={block.by ?? ''}
            onChange={({ target }) => tools.change({ ...block, by: target.value || undefined })}
          />
        </>
      )}
    </>
  );
  const empty = parts.length ? undefined : text.writeHere[type];
  const inColumn = find(tools.blocks, block.id)?.place.column !== undefined;
  return (
    <Frame
      block={block}
      label={label}
      tools={tools}
      extra={
        <>
          {block.type !== 'button' && <TurnInto block={block} tools={tools} />}
          {block.type === 'list' && <ListKind list={block} tools={tools} />}
          <TextButtons
            {...{ editor, block, tools }}
            rich={type === 'text' || type === 'list' || type === 'quote'}
            list={type === 'list'}
          />
        </>
      }
      settings={settings}
      // Right away, where `focus` of Tiptap waits a moment and the next key would go to the block.
      onEnter={() => typeAtEnd(editor.view.dom)}
    >
      <WrittenLook
        {...{ block, final, editor, empty }}
        // A column has no room for more words.
        more={type === 'text' && !inColumn ? text.typeSlash : undefined}
      />
      {(type === 'text' || type === 'heading') && (
        <SlashList
          editor={editor}
          choices={() => tools.choices(block.id)}
          onChoose={(value, index) => tools.putAt(block.id, index, value)}
        />
      )}
    </Frame>
  );
}

/** A text as it is in the email. The values are those of server/src/email-render.ts. */
function WrittenLook({
  block,
  final,
  editor,
  empty,
  more,
}: {
  block: Written;
  final: Final;
  editor: Editor;
  empty?: string;
  more?: string;
}) {
  const { type, id, style } = block;
  const box = { padding: final.padding };
  const words = textCss(final);
  const links = '[&_a]:text-(--link) [&_a]:underline';
  const className = classesOf(type, id, style);
  if (type === 'button') {
    const { width, height, innerPadding } = final;
    const room = innerPadding && { top: innerPadding.top, start: innerPadding.start };
    return (
      <div
        className={className}
        style={{
          ...boxCss({ ...box, background: final.containerBackground }),
          textAlign: final.align,
        }}
      >
        <EditText
          editor={editor}
          empty={empty}
          className={cx(
            width === 'full' ? 'block' : 'inline-block max-w-full align-top',
            width === undefined && 'min-w-[min(8rem,100%)]',
            '[&>span]:top-(--top)! [&>span]:text-inherit! [&>span]:opacity-80',
          )}
          style={
            {
              ...{ ...words, ...boxCss({ ...final, padding: innerPadding }) },
              ...{ width: width === 'full' ? undefined : width, minHeight: height },
              ...{ textAlign: 'center', '--top': `${room?.top ?? 0}px` },
            } as CSSProperties
          }
        />
      </div>
    );
  }
  return (
    <div
      className={className}
      style={{ ...boxCss({ ...box, background: final.background }), ...words }}
    >
      {block.type === 'quote' ? (
        <QuoteLook quote={block} color={final.color}>
          <EditText editor={editor} empty={empty} className={cx('[&_.tiptap>*+*]:mt-4', links)} />
        </QuoteLook>
      ) : (
        <EditText
          editor={editor}
          empty={empty}
          more={more}
          className={cx(
            type !== 'heading' && links,
            type === 'text' && '[&_.tiptap>*+*]:mt-4',
            block.type === 'list' && cx(listLook, block.ordered ? numbers : bullets),
          )}
          emptyClassName={type === 'list' ? 'ps-6' : undefined}
        />
      )}
    </div>
  );
}

function QuoteLook({
  quote: { look, by },
  color,
  children,
}: {
  quote: Extract<Leaf, { type: 'quote' }>;
  color: string;
  children: ReactNode;
}) {
  return (
    <div
      className={look === 'pull' ? 'border-y-[3px] py-4' : 'border-s-[3px] ps-4'}
      style={{ borderColor: color }}
    >
      {children}
      {by?.trim() && (
        <p
          className="mt-2 text-[14px] leading-[22px] wrap-break-word"
          // The softer color is only sure to be readable next to the usual one.
          style={{ color: color === usualColor ? '#595959' : color }}
        >
          {by}
        </p>
      )}
    </div>
  );
}

function ColumnsBlock({ block, label, tools }: { block: Columns; label: string; tools: Tools }) {
  const text = useWords(emailWords);
  const { number } = useLanguage();
  const row = useRef<HTMLDivElement>(null);
  const { columns } = block;
  const widths = widthsOf(block);
  const parts = { 1: '¼', 2: '½', 3: '¾' } as Record<number, string>;
  const nameOf = (widths: number[]) =>
    new Set(widths).size === 1 ? text.equal : widths.map((width) => parts[width]).join(' ');
  const choices = layouts[columns.length]!;
  const same = (one: number[]) => one.join() === widths.join();
  const isChosen = tools.selected?.id === block.id;
  const chosen = isChosen ? tools.selected?.column : undefined;
  const { gap = 0, reverse, verticalAlign, ...box } = finalOf(block, tools);
  const top = verticalAlign ?? 'none';
  const columnFinals = columns.map(({ style }, column) =>
    resolve(tools.look, tools.email, groupsOf(tools.blocks, { id: block.id, column }), {
      type: 'column',
      style,
    }),
  );
  return (
    <Frame
      block={block}
      label={label}
      tools={tools}
      enterTo="inside"
      onEnter={() => row.current?.querySelector<HTMLElement>('[data-block], button')?.focus()}
      settings={
        <>
          <SelectField
            label={text.howMany}
            options={[2, 3, 4].map((count) => ({ value: String(count), label: number(count) }))}
            value={String(columns.length)}
            onChange={(count) => tools.change(setWidths(block, layouts[Number(count)]![0]!))}
          />
          {choices.length > 1 && (
            <SelectField
              label={text.widths}
              options={choices.map((widths, index) => ({
                value: String(index),
                label: nameOf(widths),
              }))}
              value={String(choices.findIndex(same))}
              onChange={(index) => tools.change(setWidths(block, choices[Number(index)]!))}
            />
          )}
        </>
      }
    >
      <div
        ref={row}
        className={cx(
          'flex flex-col',
          reverse ? 'sm:flex-row-reverse' : 'sm:flex-row',
          // So there is something of the row itself to point at.
          !box.padding && 'py-2',
          classesOf('columns', block.id, block.style),
        )}
        style={{
          ...boxCss(box),
          alignItems: { none: undefined, top: 'start', middle: 'center', bottom: 'end' }[top],
        }}
      >
        {columns.map(({ width, blocks, style }, index) => (
          <Fragment key={index}>
            <ColumnLook
              id={block.id}
              {...{ index, style, final: columnFinals[index]!, aligned: Boolean(verticalAlign) }}
              share={width / columns.reduce((all, one) => all + one.width, 0)}
              gap={{ all: gap * (columns.length - 1), before: index ? gap : 0 }}
            >
              {(inner) => (
                <ol
                  data-row={block.id}
                  data-column={index}
                  aria-label={text.column(number(index + 1), number(columns.length))}
                  tabIndex={-1}
                  onFocus={(event) => {
                    if (event.target !== event.currentTarget) {
                      return;
                    }
                    event.stopPropagation();
                    tools.select({ id: block.id, column: index });
                  }}
                  className={cx(
                    'min-h-14 scroll-my-2 rounded-[4px] outline-offset-0',
                    chosen === index
                      ? 'shadow-[inset_0_0_0_2px_#7a1f45,inset_0_0_0_3px_#ffffff]'
                      : 'shadow-[inset_0_0_0_1px_#e6dade]',
                  )}
                  style={inner}
                >
                  {blocks.map((leaf) => (
                    <li key={leaf.id}>
                      <AnyBlock block={leaf} tools={tools} />
                    </li>
                  ))}
                  {!blocks.length && (
                    <li className="v-tools px-1.5 py-3">{tools.adder(block.id, index)}</li>
                  )}
                </ol>
              )}
            </ColumnLook>
            {index < columns.length - 1 &&
              choices.length > 1 &&
              isChosen &&
              chosen === undefined && (
                <Edge
                  row={row}
                  gap={gap}
                  onMove={(share) => {
                    const next = closest(columns.length, index, share, widths);
                    if (!same(next)) {
                      tools.change(setWidths(block, next));
                    }
                  }}
                />
              )}
          </Fragment>
        ))}
      </div>
    </Frame>
  );
}

function LineLook({ block, final }: { block: Extract<Leaf, { type: 'line' }>; final: Final }) {
  const { border, width, align, padding, background } = final;
  return (
    <div
      className={classesOf('line', block.id, block.style)}
      style={boxCss({ padding, background })}
    >
      <div
        style={{
          borderTop: border && `${border.width}px ${border.style} ${border.color}`,
          width: typeof width === 'number' ? width : undefined,
          maxWidth: '100%',
          marginBlock: 0,
          marginInline: { start: '0 auto', center: 'auto', end: 'auto 0' }[align],
        }}
      />
    </div>
  );
}

/** A column can have two boxes: one around it, and one inside its padding. */
function ColumnLook({
  id,
  index,
  share,
  gap,
  aligned,
  style,
  final,
  children,
}: {
  id: string;
  index: number;
  /** Its width, with all columns together as 1. */
  share: number;
  /** All the space between the columns, and what is before this one. */
  gap: { all: number; before: number };
  /** Whether someone chose where it is next to a higher column. */
  aligned: boolean;
  style?: Style;
  final: Final;
  children: (inner?: CSSProperties) => ReactNode;
}) {
  const { background, border } = final;
  // In an email the box is as high as what is in it.
  const own = !aligned && (background || border?.width) ? 'start' : undefined;
  return (
    <div
      className={cx(
        // Under each other on a phone, and next to each other from there on.
        'min-w-0 sm:ms-(--gap) sm:w-(--share) sm:flex-none',
        classesOf('column', id, style, index),
      )}
      style={
        {
          ...{ '--gap': `${gap.before}px`, '--share': `calc((100% - ${gap.all}px) * ${share})` },
          alignSelf: own,
          ...boxCss(final),
        } as CSSProperties
      }
    >
      {children(final.inner && boxCss(final.inner))}
    </div>
  );
}

/** The edge between two columns. The list of widths does the same for the keyboard. */
export function Edge({
  row,
  gap,
  onMove,
}: {
  row: { current: HTMLElement | null };
  /** Between the columns, in pixels. The edge is in the middle of it. */
  gap: number;
  onMove: (share: number) => void;
}) {
  return (
    <span
      data-edge
      style={{ insetInlineStart: gap / 2 }}
      aria-hidden
      onPointerDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
          return;
        }
        const { left, width } = row.current!.getBoundingClientRect();
        const share = (event.clientX - left) / width;
        onMove(getComputedStyle(row.current!).direction === 'rtl' ? 1 - share : share);
      }}
      className="v-tools relative z-3 -mx-3 hidden w-6 shrink-0 cursor-col-resize touch-none place-items-center self-stretch sm:grid"
    >
      <span className="h-10 w-1.5 rounded-full bg-[#7a1f45]" />
    </span>
  );
}

/** Draws a block with the component for its type, and gives it a name for screen readers. */
export function AnyBlock({ block, tools }: { block: Block; tools: Tools }) {
  const text = useWords(emailWords);
  const { number } = useLanguage();
  const nameOfKind = useNameOfKind();
  // One count for the whole email, also in columns, so every block has a name of its own.
  const place = inOrder(tools.blocks).findIndex(({ id }) => id === block.id) + 1;
  const label = text.blockAt(nameOfKind(block), number(place));
  if (block.type === 'columns') {
    return <ColumnsBlock block={block} label={label} tools={tools} />;
  }
  if (block.type === 'section') {
    return <GroupBlock block={block} label={label} tools={tools} />;
  }
  if (block.type === 'spacer') {
    return <SpacerBlock block={block} label={label} tools={tools} />;
  }
  if (block.type === 'image') {
    return <ImageBlock block={block} label={label} tools={tools} />;
  }
  if (block.type === 'gallery') {
    return <GalleryBlock block={block} label={label} tools={tools} />;
  }
  if (block.type === 'cover') {
    return <CoverBlock block={block} label={label} tools={tools} />;
  }
  if (block.type === 'video') {
    return <VideoBlock block={block} label={label} tools={tools} />;
  }
  if (block.type === 'table') {
    return <TableBlock block={block} label={label} tools={tools} />;
  }
  if (block.type === 'details') {
    return <DetailsBlock block={block} label={label} tools={tools} />;
  }
  if (block.type === 'social') {
    return <SocialBlock block={block} label={label} tools={tools} />;
  }
  if (block.type === 'menu') {
    return <MenuBlock block={block} label={label} tools={tools} />;
  }
  if (block.type === 'form') {
    return <FormPlaceBlock block={block} label={label} tools={tools} />;
  }
  if (block.type === 'preformatted') {
    return <PreformattedBlock block={block} label={label} tools={tools} />;
  }
  if (block.type === 'plugin') {
    return <PluginBlock block={block} label={label} tools={tools} />;
  }
  if (block.type === 'pattern') {
    return <PatternBlock block={block} label={label} tools={tools} />;
  }
  if (block.type !== 'line') {
    // Each kind has its own way of typing.
    return <WrittenBlock key={block.type} block={block} label={label} tools={tools} />;
  }
  return (
    <Frame block={block} label={label} tools={tools}>
      <LineLook block={block} final={finalOf(block, tools)} />
    </Frame>
  );
}
