import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  ClipboardTextIcon,
  DotsThreeIcon,
  PencilSimpleIcon,
  PlusIcon,
  TrashIcon,
  WarningIcon,
  XIcon,
} from '@phosphor-icons/react';
import { useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';

import {
  afterDraw,
  Button,
  cx,
  Dialog,
  Field,
  Glyph,
  IconButton,
  Menu,
  Notice,
  Switch,
  TextArea,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import {
  formLimits,
  hasOptions,
  unknownOptions,
  type WithOptions,
} from '../../../server/src/form-content.ts';
import { boxes, countAbove, DragHandle, DragShown, useDrag } from '../drag.tsx';
import { sure } from '../sure.ts';
import { words } from '../words.ts';
import { changeOption, insertOptions, linesOf, removeOption, setOptions } from './blocks.ts';
import type { FormTools } from './form-block.tsx';
import { box, soft, Tick } from './question-look.tsx';
import { useFormFields, type ShownField } from './use-form-fields.ts';
import { formWords } from './words.ts';

interface Props {
  block: WithOptions;
  tools: FormTools;
}

type Option = WithOptions['options'][number];

const isolate = (text: string) => `\u2068${text}\u2069`;

/** The contact field that has options of its own, and which options of the question it does not have. */
function useLimited(block: WithOptions) {
  const { fields } = useFormFields();
  const field = fields.find(({ name }) => name === block.field);
  const limited: ShownField | undefined =
    field && (field.type === 'choice' || field.type === 'choices') ? field : undefined;
  return { limited, unknown: new Set(limited ? unknownOptions(block, limited) : []) };
}

/** What someone can do with the options, on the form and in the window. */
function useOptions({ block, tools }: Props) {
  const { limited, unknown } = useLimited(block);
  const list = useRef<HTMLDivElement>(null);
  const { options } = block;
  const before = tools.published.get(block.id);
  const live = before && hasOptions(before) ? before.options : [];
  /** Someone else already uses these, so another label does not change them. */
  const isKept = (value: string) =>
    [...live, ...(limited?.options ?? [])].some((option) => option.value === value);

  /** The field is only there after the next draw. In a long list it can be out of sight. */
  const focus = (index: number) =>
    afterDraw(() =>
      (
        list.current?.querySelector<HTMLElement>(`[data-option="${index}"]`) ??
        list.current?.querySelector<HTMLElement>('[data-all]')
      )?.focus(),
    );
  const save = (next: WithOptions, what = '') => tools.change(next, what && `${block.id} ${what}`);

  const change = (index: number, next: Partial<Option>) =>
    save(changeOption(block, index, next, isKept), `option ${Object.keys(next)} ${index}`);
  function add(at = options.length, labels = ['']) {
    if (options.length >= formLimits.options) {
      return;
    }
    const next = insertOptions(block, at, labels);
    save(next);
    focus(at + next.options.length - options.length - 1);
  }
  function remove(index: number, to = Math.min(index, options.length - 2)) {
    save(removeOption(block, index));
    if (options.length > 1) {
      focus(Math.max(0, to));
    }
  }
  function reorder(next: Option[]) {
    save({ ...block, options: next });
  }
  function move(index: number, to: number) {
    if (to < 0 || to >= options.length) {
      return;
    }
    reorder(options.toSpliced(index, 1).toSpliced(to, 0, sure(options[index])));
    focus(to);
  }

  /** In the label of an option. `leave` is for after the last one. */
  const keys = (index: number, leave: () => void) => (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey) {
      return;
    }
    const isEmpty = !sure(options[index]).label;
    const by = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (by && event.altKey) {
      move(index, index + by);
    } else if (by) {
      focus(Math.max(0, Math.min(index + by, options.length - 1)));
    } else if (event.key === 'Enter' && isEmpty && index === options.length - 1) {
      if (index) {
        save(removeOption(block, index));
      }
      leave();
    } else if (event.key === 'Enter') {
      add(index + 1);
    } else if (event.key === 'Backspace' && isEmpty && !event.repeat && options.length > 1) {
      remove(index, index - 1);
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  };

  /** Several lines are several options. The first one goes where someone was typing. */
  const paste =
    (index: number) => (event: ClipboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const lines = linesOf(event.clipboardData.getData('text/plain'));
      if (lines.length < 2) {
        return;
      }
      event.preventDefault();
      const { selectionStart, selectionEnd, value } = event.currentTarget;
      const first = `${value.slice(0, selectionStart ?? 0)}${lines[0]}${value.slice(selectionEnd ?? 0)}`;
      const changed = changeOption(block, index, { label: first.slice(0, 200) }, isKept);
      const next = insertOptions(changed, index + 1, lines.slice(1));
      save(next);
      focus(index + next.options.length - options.length);
    };

  return {
    list,
    options,
    limited,
    unknown,
    save,
    change,
    add,
    remove,
    reorder,
    move,
    keys,
    paste,
    focus,
  };
}

/** With more than `most` options, the form shows the first `few` and a button for all of them. */
const [most, few] = [12, 10];

/**
 * The options right where they are on the form, and there someone types them. A dropdown is closed on the
 * form, so its options are only there while it is selected.
 */
export function OptionsOnForm({ block, tools, onAll }: Props & { onAll: () => void }) {
  const text = useWords(formWords);
  const { number } = useLanguage();
  const { list, options, change, add, remove, keys, paste } = useOptions({ block, tools });
  const isSelected = tools.selected?.id === block.id;
  /** Someone who adds one by one keeps seeing them all. */
  const [all, setAll] = useState(false);
  if (!isSelected && all) {
    setAll(false);
  }
  const isFolded = options.length > most && !all;
  const chosen = [block.default ?? []].flat();
  const isDropdown = block.type === 'dropdown';
  if (isDropdown && !isSelected) {
    return null;
  }
  const leave = () => document.querySelector<HTMLElement>(`[data-block="${block.id}"]`)?.focus();
  const button =
    'flex items-center gap-2 rounded-[8px] border border-dashed border-(--vf-field-line) px-3 text-[14px] font-semibold text-(--vf-accent) outline-(--vf-accent) hover:underline min-h-11';
  return (
    <div
      ref={list}
      role="presentation"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        leave();
      }}
      className={cx(
        'grid grid-cols-1 gap-2',
        isDropdown
          ? 'rounded-(--vf-field-corner) border border-dashed border-(--vf-field-line) p-2'
          : '@md/form:grid-cols-2',
      )}
    >
      {(isFolded ? options.slice(0, few) : options).map((option, index) => (
        <div
          // eslint-disable-next-line react/no-array-index-key -- A row has nothing of its own that stays the same while someone types.
          key={index}
          className={cx(
            box,
            'items-start! leading-6 focus-within:border-(--vf-accent) focus-within:shadow-[0_0_0_1px_var(--vf-accent)]',
          )}
        >
          {!isDropdown && (
            <Tick round={block.type === 'radio'} on={chosen.includes(option.value)} />
          )}
          {/* The hidden text makes the field as high as what is in it. */}
          <span className="grid min-w-0 grow">
            <span
              aria-hidden
              className="invisible wrap-anywhere whitespace-pre-wrap [grid-area:1/1]"
            >
              {option.label || '\u00a0'}
            </span>
            <textarea
              rows={1}
              dir="auto"
              // The frame of the block lets Tab in here once someone is inside.
              data-choose
              data-option={index}
              tabIndex={-1}
              aria-label={text.labelOf(number(index + 1))}
              placeholder={text.start.option(number(index + 1))}
              maxLength={200}
              value={option.label}
              onChange={({ target }) =>
                change(index, { label: target.value.replaceAll(/[\r\n]+/g, ' ') })
              }
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  setAll(true);
                }
                keys(index, leave)(event);
              }}
              onPaste={paste(index)}
              className="min-w-0 resize-none overflow-hidden bg-transparent text-[length:inherit] outline-none [grid-area:1/1] placeholder:text-(--vf-muted)"
            />
          </span>
          {isSelected && options.length > 1 && (
            <button
              type="button"
              data-choose
              tabIndex={-1}
              aria-label={text.deleteOption(
                isolate(option.label || text.start.option(number(index + 1))),
              )}
              onClick={() => remove(index)}
              className="-me-1.5 grid size-6 shrink-0 place-items-center rounded-[6px] text-(--vf-muted) outline-(--vf-accent) hover:outline-1 max-sm:-my-2 max-sm:-me-3 max-sm:size-11"
            >
              <Glyph icon={XIcon} size={14} />
            </button>
          )}
        </div>
      ))}
      {isFolded ? (
        <button type="button" data-all data-choose tabIndex={-1} onClick={onAll} className={button}>
          {text.allOptions(number(options.length))}
        </button>
      ) : (
        isSelected &&
        options.length < formLimits.options && (
          <button
            type="button"
            data-choose
            tabIndex={-1}
            onClick={() => {
              setAll(true);
              add();
            }}
            className={button}
          >
            <Glyph icon={PlusIcon} size={14} />
            {text.addOption}
          </button>
        )
      )}
      {!options.length && !isSelected && <span className={soft}>{text.noOptions}</span>}
    </div>
  );
}

/** In the settings: how many there are, and the way to everything that is not on the form. */
export function OptionsSummary({ block, tools }: Props) {
  const text = useWords(formWords);
  const { number } = useLanguage();
  const { limited, unknown } = useLimited(block);
  const [open, setOpen] = useState(false);
  const count = block.options.length;
  return (
    <div role="group" aria-label={text.options} className="flex flex-col items-start gap-2">
      <span aria-hidden className="text-[13.5px] leading-[18px] font-semibold">
        {text.options}
      </span>
      <p className="text-small text-text-muted">{text.typeOptions(count, number(count))}</p>
      <Button
        type="button"
        kind="second"
        size="small"
        icon={PencilSimpleIcon}
        className="max-sm:h-11"
        onClick={() => setOpen(true)}
      >
        {text.editOptions}
      </Button>
      {limited && unknown.size > 0 && (
        <Notice tone="info">{text.onlyInEntry(isolate(limited.title))}</Notice>
      )}
      {limited && limited.options.length > 0 && unknown.size > 0 && (
        <Button
          type="button"
          kind="quiet"
          size="small"
          className="text-start max-sm:min-h-11"
          onClick={() => tools.change(setOptions(block, structuredClone(limited.options)), '')}
        >
          {text.takeOptions}
        </Button>
      )}
      <OptionsDialog {...{ block, tools, open }} onClose={() => setOpen(false)} />
    </div>
  );
}

/** All options, with their values. Every change is on the form right away, and Undo takes it back. */
export function OptionsDialog({
  open,
  onClose,
  ...props
}: Props & { open: boolean; onClose: () => void }) {
  if (!open) {
    return null;
  }
  return createPortal(
    // Its keys are not for the form behind it.
    <div role="presentation" onKeyDown={(event) => event.stopPropagation()} className="contents">
      <EditOptions {...props} onClose={onClose} />
    </div>,
    document.body,
  );
}

function EditOptions({ block, tools, onClose }: Props & { onClose: () => void }) {
  const text = useWords(formWords);
  const own = useWords(words);
  const { number } = useLanguage();
  const { options, limited, unknown, list, ...all } = useOptions({ block, tools });
  const [withValues, setWithValues] = useState(() =>
    options.some(({ label, value }) => label !== value),
  );
  const [pasted, setPasted] = useState<string>();
  const [said, setSaid] = useState('');
  /** The places of the options while someone moves one with the keyboard. */
  const [order, setOrder] = useState<number[]>();
  const now = order ?? options.map((_, index) => index);
  const nameOf = (index: number) =>
    isolate(options[index]?.label || text.start.option(number(index + 1)));
  const placeIn = (order: number[], what: number) =>
    text.optionAt(nameOf(what), number(order.indexOf(what) + 1), number(order.length));
  const drag = useDrag<number, number[]>({
    ...{ layout: now, keyOf: String },
    look(list, order, what, _, y) {
      const rows = boxes(list, 'row').filter(({ id }) => id !== String(what));
      const at = countAbove(rows, y);
      const { left, width } = list.getBoundingClientRect();
      const top = rows[at] ? rows[at].box.top - 4 : (rows.at(-1)?.box.bottom ?? 0) + 4;
      const others = order.filter((index) => index !== what);
      return { next: others.toSpliced(at, 0, what), line: { left, width, top } };
    },
    step(order, what, key) {
      const by = { ArrowUp: -1, ArrowDown: 1 }[key];
      if (!by) {
        return;
      }
      const to = order.indexOf(what) + by;
      if (to < 0 || to >= order.length) {
        return order;
      }
      return order.filter((index) => index !== what).toSpliced(to, 0, what);
    },
    onPreview: setOrder,
    onSave(order, what) {
      setOrder(undefined);
      if (order.some((index, at) => index !== at)) {
        all.reorder(order.map((index) => sure(options[index])));
      }
      setSaid(placeIn(order, what));
      const to = order.indexOf(what);
      requestAnimationFrame(() =>
        list.current?.querySelector<HTMLElement>(`[data-handle="${to}"]`)?.focus(),
      );
    },
    onPicked: (state, what, order) =>
      setSaid(
        state === 'moved'
          ? placeIn(order, what)
          : text[state === 'picked' ? 'optionPicked' : 'optionBack'](nameOf(what)),
      ),
  });
  const lines = linesOf(pasted ?? '');
  /** Without what is there already. */
  const added = lines.filter((line) => !options.some(({ label }) => label === line));
  const isFull = options.length >= formLimits.options;
  return (
    <Dialog
      open
      width="wide"
      onClose={onClose}
      title={text.editOptions}
      intro={text.editOptionsText}
      actions={
        <Button type="button" onClick={onClose}>
          {own.done}
        </Button>
      }
    >
      <p role="status" className="sr-only">
        {said}
      </p>
      <Switch
        label={text.showValues}
        hint={text.showValuesHint}
        on={withValues}
        onChange={setWithValues}
      />
      {withValues && (
        <p aria-hidden className="-mb-2 ps-10 text-small font-semibold sm:hidden">
          {text.labelAndValue}
        </p>
      )}
      {withValues && (
        <div
          aria-hidden
          className="-mb-2 grid grid-cols-2 gap-x-2 ps-[34px] pe-[42px] text-small font-semibold max-sm:hidden"
        >
          <span>{text.label}</span>
          <span>{text.value}</span>
        </div>
      )}
      <div
        ref={(element) => {
          // eslint-disable-next-line react-hooks/immutability -- The list and the dragging both need this element.
          list.current = element;
          // eslint-disable-next-line react-hooks/immutability -- The list and the dragging both need this element.
          drag.list.current = element;
        }}
        role="list"
        className="flex flex-col gap-2"
      >
        {now.map((index) => {
          const option = options[index];
          if (!option) {
            return null;
          }
          const place = number(index + 1);
          return (
            <div
              key={index}
              role="listitem"
              data-row={index}
              className={cx('flex items-start gap-1', drag.shown?.what === index && 'opacity-40')}
            >
              <DragHandle
                {...drag.handle(index, option.label || place)}
                label={text.moveOption(nameOf(index))}
                isPicked={drag.isPicked(index)}
              />
              <div
                className={cx('grid min-w-0 grow gap-x-2 gap-y-1', withValues && 'sm:grid-cols-2')}
              >
                <Field
                  hideLabel
                  label={text.labelOf(place)}
                  placeholder={text.label}
                  data-option={index}
                  autoComplete="off"
                  maxLength={200}
                  value={option.label}
                  onChange={({ target }) => all.change(index, { label: target.value })}
                  onKeyDown={all.keys(index, () => {})}
                  onPaste={all.paste(index)}
                />
                {withValues && (
                  <Field
                    hideLabel
                    label={text.valueOf(place)}
                    placeholder={text.value}
                    autoComplete="off"
                    maxLength={200}
                    value={option.value}
                    onChange={({ target }) => all.change(index, { value: target.value })}
                  />
                )}
                {limited && option.value && (
                  <span
                    className={cx(
                      'flex items-center gap-1.5 text-small',
                      unknown.has(option) ? 'text-text' : 'text-text-muted',
                    )}
                  >
                    <Glyph icon={unknown.has(option) ? WarningIcon : CheckIcon} size={14} />
                    {unknown.has(option) ? text.noSuchOption : text.hasOption}
                  </span>
                )}
              </div>
              <Menu
                align="end"
                items={[
                  {
                    ...{ label: text.moveUp, icon: ArrowUpIcon, disabled: !index },
                    onSelect: () => all.move(index, index - 1),
                  },
                  {
                    ...{ label: text.moveDown, icon: ArrowDownIcon },
                    disabled: index === options.length - 1,
                    onSelect: () => all.move(index, index + 1),
                  },
                  'divider',
                  {
                    ...{ label: text.removeOption, icon: TrashIcon, danger: true },
                    onSelect: () => all.remove(index),
                  },
                ]}
                trigger={(open) => (
                  <IconButton {...open} icon={DotsThreeIcon} label={text.moreForOption(place)} />
                )}
              />
            </div>
          );
        })}
      </div>
      {isFull && <Notice tone="info">{text.mostOptions(number(formLimits.options))}</Notice>}
      {pasted === undefined ? (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            kind="second"
            icon={PlusIcon}
            disabled={isFull}
            onClick={() => all.add()}
          >
            {text.addOption}
          </Button>
          <Button
            type="button"
            kind="second"
            icon={ClipboardTextIcon}
            onClick={() => setPasted('')}
          >
            {text.pasteOptions}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3 rounded-card border border-line p-4">
          <TextArea
            autoFocus
            label={text.pasteOptions}
            hint={text.pasteHint}
            rows={6}
            value={pasted}
            onChange={({ target }) => setPasted(target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={!added.length || isFull}
              onClick={() => {
                all.add(options.length, added);
                setPasted(undefined);
              }}
            >
              {text.addPasted}
            </Button>
            <Button
              type="button"
              kind="second"
              disabled={!lines.length}
              onClick={() => {
                all.save(
                  setOptions(block, insertOptions({ ...block, options: [] }, 0, lines).options),
                );
                setPasted(undefined);
                all.focus(0);
              }}
            >
              {text.replaceOptions}
            </Button>
            <Button type="button" kind="quiet" onClick={() => setPasted(undefined)}>
              {own.cancel}
            </Button>
          </div>
        </div>
      )}
      <DragShown shown={drag.shown} />
    </Dialog>
  );
}
