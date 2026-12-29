import { CaretDownIcon, CheckIcon, MagnifyingGlassIcon } from '@phosphor-icons/react';
import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

import { cx, Glyph } from './base.tsx';
import { box, edge, FieldFrame, opens, searchBar, tall, type FieldProps } from './field-frame.tsx';
import { useText } from './language.tsx';
import { activeOption, Floating, FoundCount, useActiveInView } from './menus.tsx';
import { sure } from './sure.ts';

/** One thing to choose in a `SelectField` or a `ChoiceField`. */
export interface Option {
  value: string;
  label: string;
  /** One line that explains the choice. Only visible in the list. */
  detail?: string;
  /** A small picture in front, such as a flag. The label says it all, so it is not read aloud. */
  before?: ReactNode;
  /** The heading above choices that belong together. */
  group?: string;
  /** The language of the label, when it is not the one of the page. Such as `nl` for "Nederlands". */
  lang?: string;
}

function OptionName({ option }: { option: Option }) {
  return (
    <>
      {option.before && (
        <span aria-hidden className="flex shrink-0">
          {option.before}
        </span>
      )}
      <span className="min-w-0 grow truncate">
        <bdi lang={option.lang}>{option.label}</bdi>
      </span>
    </>
  );
}

export const optionId = (list: string, index: number) => `${list}-${index}`;

/** The choices themselves. The focus stays on the field, which says which one is active. */
export function Options({
  id,
  options,
  value,
  active,
  onActive,
  onChoose,
}: {
  id: string;
  options: Option[];
  value: string;
  active: number;
  onActive: (index: number) => void;
  onChoose: (option: Option) => void;
}) {
  const groups: { title?: string; from: number; options: Option[] }[] = [];
  options.forEach((option, index) => {
    const last = groups.at(-1);
    if (last && last.title === option.group) {
      last.options.push(option);
    } else {
      groups.push({ title: option.group, from: index, options: [option] });
    }
  });
  return groups.map(({ title, from, options }) => (
    <div key={from} role={title ? 'group' : 'none'} aria-label={title}>
      {title && (
        <p aria-hidden className="px-3 pt-2 pb-1 text-small text-text-muted">
          {title}
        </p>
      )}
      {options.map((option, place) => {
        const index = from + place;
        return (
          // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus -- The focus stays in the field, which has the keys and says what is active.
          <div
            key={option.value}
            id={optionId(id, index)}
            role="option"
            aria-selected={option.value === value}
            onClick={() => onChoose(option)}
            onPointerMove={() => onActive(index)}
            className={cx(
              'flex min-h-[38px] cursor-pointer items-center gap-2.5 rounded-control px-3 py-1.5 font-medium max-sm:min-h-11',
              index === active && activeOption,
            )}
          >
            <span className="min-w-0 grow">
              <span className="flex items-center gap-2.5">
                <OptionName option={option} />
              </span>
              {option.detail && (
                <span className="block text-small font-normal text-text-muted">
                  {' '}
                  {option.detail}
                </span>
              )}
            </span>
            {option.value === value && <Glyph icon={CheckIcon} size={16} className="text-link" />}
          </div>
        );
      })}
    </div>
  ));
}

/** What the closed field shows. */
function Chosen({ option, placeholder }: { option?: Option; placeholder?: string }) {
  const text = useText();
  if (option) {
    return <OptionName option={option} />;
  }
  return <span className="grow truncate text-text-muted">{placeholder ?? text.choose}</span>;
}

export interface SelectFieldProps extends FieldProps {
  options: Option[];
  value?: string;
  /** Only for a field that keeps its own value. The first choice, unless there is a placeholder. */
  defaultValue?: string;
  onChange?: (value: string) => void;
  /** What it says while nothing is chosen. */
  placeholder?: string;
  /** For a form that reads its fields by name. */
  name?: string;
  disabled?: boolean;
}

/** A short list to choose from. With more than seven choices, use ChoiceField. */
export function SelectField({
  options,
  value: given,
  defaultValue,
  onChange,
  placeholder,
  name,
  disabled,
  height,
  ...frame
}: SelectFieldProps) {
  const list = useId();
  const button = useRef<HTMLButtonElement>(null);
  const typed = useRef({ letters: '', at: 0 });
  const [own, setOwn] = useState(defaultValue ?? (placeholder ? '' : (options[0]?.value ?? '')));
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const value = given ?? own;
  const chosen = options.findIndex((option) => option.value === value);
  useActiveInView(open ? optionId(list, active) : undefined);

  const show = () => document.getElementById(list)?.showPopover({ source: sure(button.current) });
  const hide = () => document.getElementById(list)?.hidePopover();

  function choose(option: Option | undefined) {
    hide();
    if (!option || option.value === value) {
      return;
    }
    setOwn(option.value);
    onChange?.(option.value);
  }

  /** Goes to the choice that starts with what someone types. The same letter again goes to the next. */
  function find(letter: string) {
    const now = Date.now();
    const before = now - typed.current.at < 700 ? typed.current.letters : '';
    const letters = before + letter.toLocaleLowerCase();
    typed.current = { letters, at: now };
    const same = [...letters].every((other) => other === letters[0]);
    const wanted = same ? sure(letters[0]) : letters;
    const from = open ? active : Math.max(0, chosen);
    const start = same ? from + 1 : from;
    const found = options
      .map((_, step) => (start + step) % options.length)
      .find((index) => sure(options[index]).label.toLocaleLowerCase().startsWith(wanted));
    if (found !== undefined) {
      setActive(found);
    }
    return found;
  }

  /** The keys of a list to choose from. Typing letters goes to the option that starts with them. */
  function pressed(event: KeyboardEvent) {
    const { key } = event;
    // Leaving with Tab changes nothing.
    if (key === 'Tab') {
      return hide();
    }
    if (key === 'Escape' && open) {
      // Only the list closes, not the dialog it is in.
      event.preventDefault();
      return hide();
    }
    if (event.ctrlKey || event.metaKey) {
      return;
    }
    const typing = Date.now() - typed.current.at < 700 && typed.current.letters !== '';
    if (key.length === 1 && (key !== ' ' || typing)) {
      event.preventDefault();
      const found = find(key);
      if (!open && found !== undefined) {
        show();
        opensAt.current = found;
      }
      return;
    }
    const last = options.length - 1;
    const goal = {
      ArrowDown: Math.min(active + 1, last),
      ArrowUp: Math.max(active - 1, 0),
      PageDown: Math.min(active + 10, last),
      PageUp: Math.max(active - 10, 0),
      Home: 0,
      End: last,
    }[key];
    const picks = key === 'Enter' || key === ' ' || (open && event.altKey && key === 'ArrowUp');
    if (goal === undefined && !picks) {
      return;
    }
    event.preventDefault();
    if (!open) {
      if (key === 'Home' || key === 'End') {
        opensAt.current = goal;
      }
      show();
    } else if (picks) {
      choose(options[active]);
    } else {
      setActive(sure(goal));
    }
  }

  // Where the list starts, when that is not what was chosen.
  const opensAt = useRef<number>(undefined);

  return (
    <FieldFrame {...frame}>
      {(field) => (
        <>
          <button
            {...field}
            ref={button}
            type="button"
            role="combobox"
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-controls={list}
            aria-activedescendant={open ? optionId(list, active) : undefined}
            popoverTarget={list}
            disabled={disabled}
            onKeyDown={pressed}
            // Firefox clicks a button when the space bar comes up again.
            onKeyUp={(event) => event.key === ' ' && event.preventDefault()}
            style={tall(height)}
            className={cx(
              box,
              edge(frame.error || frame.invalid),
              'flex items-center gap-2.5 text-start',
            )}
          >
            <Chosen option={options[chosen]} placeholder={placeholder} />
            <Glyph icon={CaretDownIcon} size={14} />
          </button>
          {name && <input type="hidden" name={name} value={value} disabled={disabled} />}
          <Floating
            id={list}
            role="listbox"
            aria-label={frame.label}
            asWide
            className="max-h-[min(320px,calc(100dvh-16px))] max-w-[calc(100vw-16px)] overflow-y-auto p-1.5"
            onOpen={() => {
              setOpen(true);
              setActive(opensAt.current ?? Math.max(0, chosen));
              opensAt.current = undefined;
              // Safari does not focus a button that someone clicks.
              button.current?.focus();
            }}
            onClose={() => setOpen(false)}
            // The focus stays on the field, also when someone clicks in the list.
            onMouseDown={(event) => event.preventDefault()}
          >
            <Options
              id={list}
              options={options}
              value={value}
              active={open ? active : -1}
              onActive={setActive}
              onChoose={choose}
            />
          </Floating>
        </>
      )}
    </FieldFrame>
  );
}

export interface ChoiceFieldProps extends FieldProps {
  options: Option[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** For `FormErrors`, so a line about this field goes to it. */
  name?: string;
  /**
   * For a list that the server searches. It gets what someone types, and an empty text when the list
   * closes. Give what was found as `options`.
   */
  onSearch?: (query: string) => void;
  /** The choice of now, when it can be missing from `options`. */
  chosen?: Option;
}

/** A long list with a search field on top. */
export function ChoiceField({
  options,
  value,
  onChange,
  placeholder,
  name,
  onSearch,
  chosen,
  height,
  ...frame
}: ChoiceFieldProps) {
  const text = useText();
  const id = useId();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const search = useRef<HTMLInputElement>(null);
  const found = onSearch
    ? options
    : options.filter((option) => option.label.toLowerCase().includes(query.trim().toLowerCase()));
  const current = Math.min(active, found.length - 1);
  const list = `${id}-list`;
  useActiveInView(found[current] && optionId(list, current));

  function choose(option: Option) {
    onChange(option.value);
    document.getElementById(id)?.hidePopover();
  }

  function pressed(event: KeyboardEvent) {
    if (event.key === 'ArrowDown') {
      setActive((current + 1) % found.length);
    } else if (event.key === 'ArrowUp') {
      setActive((current - 1 + found.length) % found.length);
    } else if (event.key === 'Enter' && found[current]) {
      choose(found[current]);
    } else {
      return;
    }
    event.preventDefault();
  }

  return (
    <FieldFrame {...frame}>
      {(field) => (
        <>
          <button
            type="button"
            {...opens(field)}
            data-name={name}
            popoverTarget={id}
            aria-haspopup="listbox"
            style={tall(height)}
            className={cx(
              box,
              edge(frame.error || frame.invalid),
              'flex items-center gap-2 text-start',
            )}
          >
            <span id={`${field.id}-value`} className="flex min-w-0 grow items-center gap-2.5">
              <Chosen
                option={options.find((option) => option.value === value) ?? chosen}
                placeholder={placeholder}
              />
            </span>
            <Glyph icon={CaretDownIcon} size={14} />
          </button>
          <Floating
            id={id}
            className="w-[300px] p-1.5"
            onOpen={() => {
              setActive(
                Math.max(
                  0,
                  options.findIndex((option) => option.value === value),
                ),
              );
              search.current?.focus();
            }}
            onClose={() => {
              setQuery('');
              onSearch?.('');
            }}
          >
            <div className={searchBar}>
              <Glyph icon={MagnifyingGlassIcon} size={16} className="text-text-muted" />
              <input
                ref={search}
                role="combobox"
                aria-expanded
                aria-controls={list}
                aria-activedescendant={found[current] && optionId(list, current)}
                aria-label={text.searchIn(frame.label)}
                placeholder={text.search}
                value={query}
                onChange={(event) => {
                  setActive(0);
                  setQuery(event.target.value);
                  onSearch?.(event.target.value);
                }}
                onKeyDown={pressed}
                className="min-w-0 grow bg-transparent outline-none placeholder:text-text-muted"
              />
            </div>
            {query && <FoundCount count={found.length} />}
            {/* eslint-disable-next-line jsx-a11y/interactive-supports-focus -- The focus stays in the field, which has the keys and says what is active. */}
            <div
              id={list}
              role="listbox"
              aria-label={frame.label}
              // The focus stays in the search. In a dialog it would go there, and close the list.
              onMouseDown={(event) => event.preventDefault()}
              className="max-h-64 overflow-y-auto"
            >
              {found.length === 0 && (
                <p className="px-3 py-2 text-text-muted">{text.nothingFound}</p>
              )}
              <Options
                id={list}
                options={found}
                value={value}
                active={current}
                onActive={setActive}
                onChoose={choose}
              />
            </div>
          </Floating>
        </>
      )}
    </FieldFrame>
  );
}
