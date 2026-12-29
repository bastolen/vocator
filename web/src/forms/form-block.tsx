import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowLineDownIcon,
  ArrowLineRightIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  AtIcon,
  BoundingBoxIcon,
  CalendarBlankIcon,
  CaretCircleDownIcon,
  CheckSquareIcon,
  ColumnsIcon,
  EyeSlashIcon,
  GlobeIcon,
  HandshakeIcon,
  HashIcon,
  ImageIcon,
  LinkIcon,
  ListChecksIcon,
  ParagraphIcon,
  PhoneIcon,
  PuzzlePieceIcon,
  RadioButtonIcon,
  SlidersHorizontalIcon,
  SplitVerticalIcon,
  StarIcon,
  TextAaIcon,
  TextAlignLeftIcon,
  TextTIcon,
} from '@phosphor-icons/react';
import { Fragment, useRef, useState, type CSSProperties, type ReactNode } from 'react';

import { cx, SelectField, Stack, useLanguage, useWords } from '@vocator/ui-kit';

import { layouts } from '../../../server/src/email-content.ts';
import {
  hasOptions,
  isQuestion,
  type FormBlock,
  type FormColumns,
  type FormLeaf,
  type FormLine,
  type FormSection,
  type FormStep,
  type Question,
} from '../../../server/src/form-content.ts';
import { BlockFrame, type FrameTools, type Way } from '../editor/block-frame.tsx';
import { closest, find, inOrder, setWidths, step, widthsOf } from '../editor/tree.ts';
import { FormatButtons } from '../emails/block-parts.tsx';
import { Edge } from '../emails/block.tsx';
import { EmailPicture, enter, NoPicture } from '../emails/media.tsx';
import { EditText, useTextEditor } from '../emails/rich-text.tsx';
import { emailWords } from '../emails/words.ts';
import { PictureField } from '../pictures/picture-field.tsx';
import { sure } from '../sure.ts';
import { isColumns, isConditional, withTitle } from './blocks.ts';
import { ConditionLine, ConditionSettings } from './conditions.tsx';
import { OptionsDialog, OptionsOnForm } from './options.tsx';
import { useNameOfKind } from './plugin-questions.tsx';
import { headingLook, headingSizes, QuestionLook, textLook } from './question-look.tsx';
import { QuestionSettings } from './question-settings.tsx';
import { formWords } from './words.ts';

export const formIcons = {
  text: TextTIcon,
  'long-text': TextAlignLeftIcon,
  email: AtIcon,
  phone: PhoneIcon,
  number: HashIcon,
  url: LinkIcon,
  date: CalendarBlankIcon,
  country: GlobeIcon,
  dropdown: CaretCircleDownIcon,
  radio: RadioButtonIcon,
  checkboxes: ListChecksIcon,
  checkbox: CheckSquareIcon,
  consent: HandshakeIcon,
  rating: StarIcon,
  slider: SlidersHorizontalIcon,
  hidden: EyeSlashIcon,
  plugin: PuzzlePieceIcon,
  heading: TextAaIcon,
  paragraph: ParagraphIcon,
  image: ImageIcon,
  columns: ColumnsIcon,
  section: BoundingBoxIcon,
  step: SplitVerticalIcon,
};

/** What every block can do, from the builder around it. */
export interface FormTools extends FrameTools {
  blocks: FormBlock[];
  /** The questions of the published version by their id. Their names are fixed. */
  published: ReadonlyMap<string, Question>;
  /**
   * `what` is what changed. The same again within a moment is one step for Undo. Empty makes it a
   * step of its own.
   */
  change: (block: FormBlock, what?: string) => void;
  /** The button that adds a question to an empty column or group. */
  adder: (row: string, column?: number) => ReactNode;
}

interface Props<B extends FormBlock> {
  block: B;
  label: string;
  tools: FormTools;
}

/** Around every block. A block that not everyone gets says so, and has the condition with its settings. */
function Frame({
  block,
  label,
  tools,
  enterTo = 'type',
  settings,
  children,
  ...frame
}: Props<FormBlock> & {
  extra?: ReactNode;
  settings?: ReactNode;
  onEnter?: () => void;
  enterTo?: keyof (typeof emailWords)['en']['enterTo'];
  children: ReactNode;
}) {
  const text = useWords(emailWords);
  const { id } = block;
  const place = find(tools.blocks, id)?.place;
  const isInGroup = place?.row !== undefined && place.column === undefined;
  const ways: [Way, string, typeof ArrowUpIcon][] = [
    ['up', text.up, ArrowUpIcon],
    ['down', text.down, ArrowDownIcon],
    ['before', text.columnBefore, ArrowLeftIcon],
    ['after', text.columnAfter, ArrowRightIcon],
    ['out', isInGroup ? text.outOfGroup : text.outOfColumns, ArrowLineDownIcon],
  ];
  // Only where there is a group next to it.
  if (step(tools.blocks, id, 'in')) {
    ways.push(['in', text.intoGroup, ArrowLineRightIcon]);
  }
  const moves = ways.map(([way, label, icon]) => ({
    ...{ label, icon, disabled: !step(tools.blocks, id, way) },
    onSelect: () => tools.move(id, way),
  }));
  const all = isConditional(block) ? (
    <Stack>
      {settings}
      <ConditionSettings block={block} tools={tools} />
    </Stack>
  ) : (
    settings
  );
  return (
    <BlockFrame
      {...{ id, label, tools, moves, ...frame }}
      settings={all}
      enterTo={text.enterTo[enterTo]}
    >
      {isConditional(block) && <ConditionLine block={block} tools={tools} />}
      {children}
    </BlockFrame>
  );
}

/** Goes from the block to the text in it. */
const type = (id: string) =>
  document.querySelector<HTMLElement>(`[data-block="${id}"] .tiptap`)?.focus();

/** A text without any formatting, right where it is on the form. */
function PlainText({
  label,
  value,
  empty,
  className,
  onChange,
}: {
  label: string;
  value: string;
  empty: string;
  className?: string;
  onChange: (value: string) => void;
}) {
  const editor = useTextEditor({
    kind: 'button',
    written: { lines: [{ text: value ? [{ type: 'text', text: value }] : [] }] },
    label: `${label}: ${empty}`,
    onLines: ([line]) =>
      onChange((line?.text ?? []).map((part) => (part.type === 'text' ? part.text : '')).join('')),
  });
  return (
    <EditText
      editor={editor}
      empty={value ? undefined : empty}
      // Without words it would have no width, and nobody could press on it.
      className={cx('max-w-full min-w-0 wrap-anywhere', !value && 'min-w-56', className)}
    />
  );
}

function QuestionBlock({ block, label, tools }: Props<Question>) {
  const { write } = useWords(formWords);
  const [all, setAll] = useState(false);
  const isStatement = block.type === 'checkbox' || block.type === 'consent';
  return (
    <Frame
      {...{ block, label, tools }}
      onEnter={() => type(block.id)}
      settings={<QuestionSettings block={block} tools={tools} />}
    >
      <div className="p-2.5">
        <QuestionLook
          block={block}
          title={
            <PlainText
              label={label}
              value={block.title}
              empty={
                block.type === 'hidden'
                  ? write.hidden
                  : isStatement
                    ? write.statement
                    : write.question
              }
              onChange={(title) =>
                tools.change(
                  withTitle(block, title, tools.blocks, tools.published.has(block.id)),
                  `${block.id} title`,
                )
              }
            />
          }
          options={
            hasOptions(block) && (
              <OptionsOnForm block={block} tools={tools} onAll={() => setAll(true)} />
            )
          }
        />
      </div>
      {hasOptions(block) && (
        <OptionsDialog block={block} tools={tools} open={all} onClose={() => setAll(false)} />
      )}
    </Frame>
  );
}

function HeadingBlock({ block, label, tools }: Props<Extract<FormLeaf, { type: 'heading' }>>) {
  const text = useWords(formWords);
  return (
    <Frame
      {...{ block, label, tools }}
      onEnter={() => type(block.id)}
      settings={
        <SelectField
          label={text.level}
          options={headingSizes.map((_, index) => ({
            value: String(index + 1),
            label: text.headingAt(index + 1),
          }))}
          value={String(block.level)}
          onChange={(level) =>
            tools.change({ ...block, level: Number(level) as typeof block.level }, '')
          }
        />
      }
    >
      <div className="p-2.5">
        <PlainText
          label={label}
          value={block.text}
          empty={text.write.heading}
          className={cx(headingLook, headingSizes[block.level - 1])}
          onChange={(words) => tools.change({ ...block, text: words })}
        />
      </div>
    </Frame>
  );
}

function ParagraphBlock({ block, label, tools }: Props<Extract<FormLeaf, { type: 'paragraph' }>>) {
  const { write } = useWords(formWords);
  const isEmpty = !block.lines.some(({ text }) => text.length);
  const editor = useTextEditor({
    kind: 'paragraphs',
    written: { lines: block.lines.length ? block.lines : [{ text: [] }] },
    label: `${label}: ${write.text}`,
    // Someone can paste something with a color, and a form has none.
    onLines: (lines) => tools.change({ ...block, lines: lines.map(toLine) }),
  });
  return (
    <Frame
      {...{ block, label, tools }}
      onEnter={() => type(block.id)}
      extra={<FormatButtons editor={editor} />}
    >
      <EditText
        editor={editor}
        empty={isEmpty ? write.text : undefined}
        emptyClassName="p-2.5"
        className={cx(textLook, 'p-2.5 [&_a]:text-(--vf-link) [&_a]:underline [&_p+p]:mt-3')}
      />
    </Frame>
  );
}

const toLine = ({ text }: { text: { type: string }[] }): FormLine => ({
  text: text.flatMap((part) => {
    if (part.type !== 'text') {
      return [];
    }
    const { color: _, ...kept } = part as FormLine['text'][number] & { color?: string };
    return [kept];
  }),
});

function ImageBlock({ block, label, tools }: Props<Extract<FormLeaf, { type: 'image' }>>) {
  const text = useWords(formWords);
  const { picture, alt } = block;
  return (
    <Frame
      {...{ block, label, tools }}
      enterTo="picture"
      onEnter={picture ? undefined : () => enter(block.id)}
      settings={
        <PictureField
          label={text.kinds.image}
          value={picture ? { picture, alt } : undefined}
          onChange={(value) =>
            tools.change(
              { ...block, picture: value?.picture, alt: value?.alt },
              value?.picture === picture ? `${block.id} alt` : '',
            )
          }
        />
      }
    >
      <div className="p-2.5">
        {picture ? (
          <EmailPicture id={picture} alt={alt} style={{ borderRadius: 8 }} />
        ) : (
          <NoPicture
            onChoose={({ id, alt }) =>
              tools.change({ ...block, picture: id, alt: alt || undefined }, '')
            }
          />
        )}
      </div>
    </Frame>
  );
}

const columnGap = 12;

/** Next to each other from a certain width, and under each other on a phone. */
const columnStyle = ({ columns }: FormColumns, index: number) => {
  const all = columns.reduce((sum, { width }) => sum + width, 0);
  const gaps = columnGap * (columns.length - 1);
  return {
    '--gap': `${index ? columnGap : 0}px`,
    '--share': `calc((100% - ${gaps}px) * ${sure(columns[index]).width / all})`,
  } as CSSProperties;
};
const columnLook = '@container/form min-w-0 sm:ms-(--gap) sm:w-(--share) sm:flex-none';

function ColumnsBlock({ block, label, tools }: Props<FormColumns>) {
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
  return (
    <Frame
      {...{ block, label, tools }}
      enterTo="inside"
      onEnter={() => row.current?.querySelector<HTMLElement>('[data-block], button')?.focus()}
      settings={
        <Stack>
          <SelectField
            label={text.howMany}
            options={[2, 3, 4].map((count) => ({ value: String(count), label: number(count) }))}
            value={String(columns.length)}
            onChange={(count) =>
              tools.change(setWidths(block, sure(sure(layouts[Number(count)])[0])), '')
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
              onChange={(index) => tools.change(setWidths(block, sure(choices[Number(index)])), '')}
            />
          )}
        </Stack>
      }
    >
      {/* So there is something of the row itself to point at. */}
      <div ref={row} className="flex flex-col py-2 sm:flex-row">
        {columns.map(({ blocks }, index) => (
          // eslint-disable-next-line react/no-array-index-key -- Its place is what makes it this one.
          <Fragment key={index}>
            <div className={columnLook} style={columnStyle(block, index)}>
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
                    ? 'shadow-[inset_0_0_0_2px_var(--vf-accent),inset_0_0_0_3px_var(--vf-paper)]'
                    : 'shadow-[inset_0_0_0_1px_var(--vf-track)]',
                )}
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
            </div>
            {index < columns.length - 1 &&
              choices.length > 1 &&
              isChosen &&
              chosen === undefined && (
                <Edge
                  row={row}
                  gap={columnGap}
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

/** Blocks that belong together. Visitors do not see the group itself. */
function GroupBlock({ block, label, tools }: Props<FormSection>) {
  const text = useWords(formWords);
  const list = useRef<HTMLOListElement>(null);
  const { blocks } = block;
  return (
    <Frame
      {...{ block, label, tools }}
      enterTo="inside"
      onEnter={() => list.current?.querySelector<HTMLElement>('[data-block], button')?.focus()}
    >
      <div className="py-2">
        <ol
          ref={list}
          data-row={block.id}
          aria-label={text.kinds.section}
          className="min-h-14 rounded-[4px] shadow-[inset_0_0_0_1px_var(--vf-track)]"
        >
          {blocks.map((inside) => (
            <li key={inside.id}>
              <AnyBlock block={inside} tools={tools} />
            </li>
          ))}
          {!blocks.length && <li className="v-tools px-1.5 py-3">{tools.adder(block.id)}</li>}
        </ol>
      </div>
    </Frame>
  );
}

/** Where the next step starts. */
function StepBlock({ block, label, tools }: Props<FormStep>) {
  const text = useWords(formWords);
  const { number } = useLanguage();
  const steps = tools.blocks.filter(({ type }) => type === 'step');
  const place = steps.findIndex(({ id }) => id === block.id) + 2;
  const line = (
    <span aria-hidden className="grow border-t-[1.5px] border-dashed border-(--vf-field-line)" />
  );
  return (
    <Frame {...{ block, label, tools }}>
      <div
        dir={document.documentElement.dir}
        className="v-tools flex items-center gap-3 px-2.5 py-4 text-small font-semibold text-(--vf-muted)"
      >
        {line}
        {text.stepAt(number(place), number(steps.length + 1))}
        {line}
      </div>
    </Frame>
  );
}

export function AnyBlock({ block, tools }: { block: FormBlock; tools: FormTools }) {
  const text = useWords(emailWords);
  const { number } = useLanguage();
  const nameOfKind = useNameOfKind();
  // One count for the whole form, also in columns, so every block has a name of its own.
  const place = inOrder(tools.blocks).findIndex(({ id }) => id === block.id) + 1;
  const label = text.blockAt(nameOfKind(block), number(place));
  if (isColumns(block)) {
    return <ColumnsBlock {...{ block, label, tools }} />;
  }
  if (isQuestion(block)) {
    return <QuestionBlock {...{ block, label, tools }} />;
  }
  if (block.type === 'heading') {
    return <HeadingBlock {...{ block, label, tools }} />;
  }
  if (block.type === 'section') {
    return <GroupBlock {...{ block, label, tools }} />;
  }
  if (block.type === 'step') {
    return <StepBlock {...{ block, label, tools }} />;
  }
  if (block.type === 'paragraph') {
    return <ParagraphBlock {...{ block, label, tools }} />;
  }
  return <ImageBlock {...{ block, label, tools }} />;
}
