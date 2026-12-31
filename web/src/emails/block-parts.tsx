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
  MinusIcon,
  MonitorPlayIcon,
  PanoramaIcon,
  PuzzlePieceIcon,
  QuotesIcon,
  SelectionSlashIcon,
  ShareNetworkIcon,
  SquaresFourIcon,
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
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';

import { useMergeFields } from '@vocator/plugin-kit/screen';
import {
  afterDraw,
  Button,
  ColorChoices,
  IconButton,
  fieldItems,
  Menu,
  Popover,
  Stack,
  useLanguage,
  useWords,
  type MenuItem,
} from '@vocator/ui-kit';

import {
  linkProblem,
  websiteField,
  type Block,
  type Columns,
  type Leaf,
} from '../../../server/src/email-content.ts';
import {
  colourOf,
  resolve,
  type EmailStyle,
  type Final,
  type Group,
  type Style,
  type Styled,
} from '../../../server/src/email-style.ts';
import { isMac, withMod } from '../device.ts';
import { BlockFrame, keepFocus, type FrameTools, type Way } from '../editor/block-frame.tsx';
import type { Inside } from '../patterns/use-patterns.ts';
import { patternWords } from '../patterns/words.ts';
import { sure } from '../sure.ts';
import { find, isGroup, step } from './blocks.ts';
import { LinkField } from './link-field.tsx';
import { complete } from './link-parts.ts';
import { groupsOf, mergeStyle, type Look } from './look.ts';
import { canMove, insertField, moveItem } from './rich-text.tsx';
import type { Choice } from './slash-list.tsx';
import { behindOf, hardToRead, hasStyle, StylePanel, useThemeColors } from './style-panel.tsx';
import { styleWords } from './style-words.ts';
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

/** Draws a block of any type, for a block that has others inside. */
export type BlockComponent = ComponentType<{ block: Block; tools: Tools }>;

/** How a block looks, with what its groups, the email and the theme give it. */
export const finalOf = (block: Block, { blocks, look, email }: Tools): Final =>
  resolve(look, email, groupsOf(blocks, { id: block.id }), block);

/** The settings for the look of a block, or of the column that is selected in it. */
export function LookSettings({ block, tools }: { block: Block; tools: Tools }) {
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
    afterDraw(() => insertField(editor, fields, field));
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
export function TextColor({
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

/**
 * What an address is called in the text: without the start, and without its merge tags. When one says
 * to which website it goes, that one is the text.
 */
export const shortLink = (href: string) => {
  const website = websiteField(href);
  if (website) {
    return `{{${website.field}|${website.fallback}}}`;
  }
  const [start] = href.split('{{', 1);
  return start === href
    ? href.replace(/^(mailto|tel):/, '')
    : sure(start).replace(/[?#&][^?#&]*$/, '');
};

export function LinkForm({
  editor,
  link,
  empty,
}: {
  editor: Editor;
  link?: string;
  empty: boolean;
}) {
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
