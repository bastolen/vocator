import { ListBulletsIcon, ListNumbersIcon, SwapIcon } from '@phosphor-icons/react';
import type { Editor } from '@tiptap/core';
import { Fragment, useRef, useState, type CSSProperties, type ReactNode } from 'react';

import {
  afterDraw,
  cx,
  Field,
  IconButton,
  Menu,
  NumberField,
  Segmented,
  SelectField,
  Switch,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import {
  firstNumber,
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
  type Final,
  type Style,
} from '../../../server/src/email-style.ts';
import { keepFocus } from '../editor/block-frame.tsx';
import { PatternBlock } from '../patterns/pattern-block.tsx';
import { sure } from '../sure.ts';
import { useNewest } from '../use-newest.ts';
import {
  blockIcons,
  type Tools,
  finalOf,
  Frame,
  TextButtons,
  headingIcons,
  Buttons,
} from './block-parts.tsx';
import {
  closest,
  find,
  inOrder,
  partsOf,
  fromPieces,
  kindOf,
  leaveList,
  leaveQuote,
  setWidths,
  splitHeading,
  startList,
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
import { boxCss, classesOf, groupsOf, textCss } from './look.ts';
import { MenuBlock } from './menu.tsx';
import { PluginBlock } from './plugin-block.tsx';
import { useNameOfKind } from './plugin-blocks.tsx';
import { PreformattedBlock } from './preformatted.tsx';
import { EditText, typeAtEnd, useTextEditor } from './rich-text.tsx';
import { SlashList } from './slash-list.tsx';
import { SocialBlock } from './social.tsx';
import { SpacerBlock } from './spacer.tsx';
import { TableBlock } from './table.tsx';
import type { Written as Words } from './text-doc.ts';
import { VideoBlock } from './video.tsx';
import { emailWords } from './words.ts';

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
            afterDraw(() =>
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
  const now = useNewest(block);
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
      tools.swap(block.id, next, sure(next.at(-1)).id, 'end');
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
  const choices = sure(layouts[columns.length]);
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
            onChange={(count) =>
              tools.change(setWidths(block, sure(sure(layouts[Number(count)])[0])))
            }
          />
          {choices.length > 1 && (
            <SelectField
              label={text.widths}
              options={choices.map((widths, index) => ({
                value: String(index),
                label: nameOf(widths),
              }))}
              value={String(choices.findIndex(same))}
              onChange={(index) => tools.change(setWidths(block, sure(choices[Number(index)])))}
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
          // eslint-disable-next-line react/no-array-index-key -- Its place is what makes it this one.
          <Fragment key={index}>
            <ColumnLook
              id={block.id}
              {...{
                index,
                style,
                final: sure(columnFinals[index]),
                aligned: Boolean(verticalAlign),
              }}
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
        const { left, width } = sure(row.current).getBoundingClientRect();
        const share = (event.clientX - left) / width;
        onMove(getComputedStyle(sure(row.current)).direction === 'rtl' ? 1 - share : share);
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
    return <GroupBlock Any={AnyBlock} block={block} label={label} tools={tools} />;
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
    return <CoverBlock Any={AnyBlock} block={block} label={label} tools={tools} />;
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
    return <PatternBlock Any={AnyBlock} block={block} label={label} tools={tools} />;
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
