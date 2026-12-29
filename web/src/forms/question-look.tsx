import { CaretDownIcon, CalendarBlankIcon, StarIcon } from '@phosphor-icons/react';
import type { ReactNode } from 'react';

import { cx, Glyph, useLanguage, useWords } from '@vocator/ui-kit';

import type { PluginQuestion, Question, QuestionType } from '../../../server/src/form-content.ts';
import { ErrorBoundary } from '../error-boundary.tsx';
import { usePluginQuestions } from './plugin-questions.tsx';
import { useCountryName } from './use-country-name.ts';
import { formWords } from './words.ts';

/**
 * How a form looks. The colors are those of its theme, so they stay the same when Vocator is dark. Nothing here can be filled in: it is a picture of the question.
 */

export const box =
  'flex min-h-11 w-full items-center gap-2 rounded-(--vf-field-corner) border border-(--vf-field-line) bg-(--vf-field-paper) px-3 py-2 text-(--vf-field-text)';
export const soft = 'text-(--vf-muted)';

/** What is in a field at the start, or else its placeholder. */
function Filled({ value, placeholder }: { value?: string | number; placeholder?: string }) {
  const isEmpty = value === undefined || value === '';
  return (
    <bdi className={cx('min-w-0 grow truncate', isEmpty && soft)}>
      {isEmpty ? placeholder || '\u00a0' : value}
    </bdi>
  );
}

export function Tick({ round, on }: { round?: boolean; on?: boolean }) {
  return (
    <span
      aria-hidden
      className={cx(
        'mt-0.5 grid size-5 shrink-0 place-items-center border-[1.5px] bg-(--vf-field-paper)',
        round ? 'rounded-full' : 'rounded-[5px]',
        on ? 'border-(--vf-accent)' : 'border-(--vf-field-line)',
      )}
    >
      {on && (
        <span
          className={cx('size-2.5 bg-(--vf-accent)', round ? 'rounded-full' : 'rounded-[2px]')}
        />
      )}
    </span>
  );
}

/** The part of each kind of question below its title. */
const parts: {
  [Type in Exclude<QuestionType, 'plugin' | 'checkbox' | 'consent' | 'hidden'>]: (props: {
    block: Extract<Question, { type: Type }>;
  }) => ReactNode;
} = {
  text: ({ block }) => <TypedLook {...block} value={block.default} />,
  email: ({ block }) => <TypedLook {...block} value={block.default} />,
  phone: ({ block }) => <TypedLook {...block} value={block.default} />,
  url: ({ block }) => <TypedLook {...block} value={block.default} />,
  number: ({ block }) => <TypedLook {...block} value={block.default} />,
  'long-text': ({ block: { default: value, placeholder } }) => (
    <span className={cx(box, 'min-h-24 items-start! whitespace-pre-wrap', !value && soft)}>
      {value || placeholder}
    </span>
  ),
  date: DateLook,
  country: CountryLook,
  dropdown: DropdownLook,
  // Only their options.
  radio: () => null,
  checkboxes: () => null,
  rating: RatingLook,
  slider: ({ block: { least, most, default: value = least } }) => (
    <span className="flex items-center gap-3 text-[15px]">
      <bdi>{least}</bdi>
      <span aria-hidden className="relative h-1.5 grow rounded-full bg-(--vf-track)">
        <span
          className="absolute top-1/2 size-5 -translate-y-1/2 rounded-full bg-(--vf-accent)"
          style={{
            insetInlineStart: `calc((100% - 20px) * ${Math.min(1, Math.max(0, (value - least) / (most - least || 1)))})`,
          }}
        />
      </span>
      <bdi>{most}</bdi>
    </span>
  ),
};

function TypedLook({ value, placeholder }: { value?: string | number; placeholder?: string }) {
  return (
    <span className={box}>
      <Filled value={value} placeholder={placeholder} />
    </span>
  );
}

function DateLook({ block: { default: value } }: { block: Extract<Question, { type: 'date' }> }) {
  const { date } = useLanguage();
  const isDate = value && !Number.isNaN(Date.parse(value));
  return (
    <span className={box}>
      <Filled value={isDate ? date(value, { dateStyle: 'long', timeZone: 'UTC' }) : ''} />
      <Glyph icon={CalendarBlankIcon} size={18} className={soft} />
    </span>
  );
}

function CountryLook({
  block: { default: value },
}: {
  block: Extract<Question, { type: 'country' }>;
}) {
  const text = useWords(formWords);
  const countryName = useCountryName();
  return (
    <span className={box}>
      <Filled value={value && countryName(value)} placeholder={text.choose} />
      <Glyph icon={CaretDownIcon} size={16} className={soft} />
    </span>
  );
}

function DropdownLook({ block }: { block: Extract<Question, { type: 'dropdown' }> }) {
  const text = useWords(formWords);
  const { options, default: value, placeholder } = block;
  return (
    <span className={box}>
      <Filled
        value={options.find((option) => option.value === value)?.label}
        placeholder={placeholder || text.choose}
      />
      <Glyph icon={CaretDownIcon} size={16} className={soft} />
    </span>
  );
}

function RatingLook({ block }: { block: Extract<Question, { type: 'rating' }> }) {
  const text = useWords(formWords);
  const { number } = useLanguage();
  const { most, default: value = 0 } = block;
  return (
    <span role="img" aria-label={text.stars(number(most))} className="flex flex-wrap gap-1.5">
      {Array.from({ length: most }, (_, index) => (
        <StarIcon
          key={index}
          aria-hidden
          size={28}
          weight={index < value ? 'fill' : 'regular'}
          className="text-(--vf-accent)"
        />
      ))}
    </span>
  );
}

function PluginLook({ block }: { block: PluginQuestion }) {
  const text = useWords(formWords);
  const known = usePluginQuestions().find(block);
  const pluginName = known?.pluginName ?? (block.pluginName || block.plugin);
  const note = (words: string) => <span className={soft}>{words}</span>;
  if (!known) {
    return note(text.pluginGone(pluginName));
  }
  if (!known.screen) {
    return note(known.state === 'loading' ? text.pluginLoading : text.pluginFailed(pluginName));
  }
  const { Show } = known.screen;
  return (
    <ErrorBoundary retryOn={block.settings} instead={note(text.pluginFailed(pluginName))}>
      <Show settings={block.settings} />
    </ErrorBoundary>
  );
}

/** A question. The builder gives a `title` and `options` that someone can type in. */
export function QuestionLook({
  block,
  title,
  options,
}: {
  block: Question;
  title: ReactNode;
  options?: ReactNode;
}) {
  const text = useWords(formWords);
  const isRequired = block.type !== 'hidden' && block.required;
  const mark = isRequired && (
    <>
      <span aria-hidden className="text-(--vf-error)">
        *
      </span>
      <span className="sr-only">({text.isRequired})</span>
    </>
  );
  const help = block.type !== 'hidden' && block.help && (
    <p className={cx('text-[14px] wrap-anywhere whitespace-pre-wrap', soft)}>{block.help}</p>
  );
  if (block.type === 'hidden') {
    return (
      <div className="flex flex-col gap-1 rounded-[8px] border-[1.5px] border-dashed border-(--vf-field-line) p-3">
        <div className="font-semibold">{title}</div>
        <p className={cx('text-[14px]', soft)}>{text.isHidden}</p>
      </div>
    );
  }
  if (block.type === 'checkbox' || block.type === 'consent') {
    const linkText = block.type === 'consent' && block.linkText?.trim();
    return (
      <div className="flex items-start gap-2.5">
        <Tick on={block.checked} />
        <div className="flex min-w-0 grow flex-col gap-1">
          <div className="flex flex-wrap items-start gap-x-1.5">
            {title}
            {linkText && <bdi className="text-(--vf-link) underline">{linkText}</bdi>}
            {mark}
          </div>
          {help}
        </div>
      </div>
    );
  }
  const Part = block.type === 'plugin' ? PluginLook : parts[block.type];
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-start gap-1 font-semibold">
        {title}
        {mark}
      </div>
      {/* TypeScript cannot see that the part belongs to this kind of block. */}
      <Part block={block as never} />
      {options}
      {help}
    </div>
  );
}

export const headingSizes = [
  'text-[32px] leading-[40px]',
  'text-[26px] leading-[34px]',
  'text-[21px] leading-[29px]',
  'text-[18px] leading-[26px]',
  'text-[16px] leading-[24px]',
  'text-[14px] leading-[22px]',
];
export const headingLook =
  '[font-family:var(--vf-heading-font)] font-semibold text-(--vf-heading-color) wrap-anywhere';
export const textLook = 'flex flex-col gap-3 wrap-anywhere';
export const submitLook =
  'min-h-12 rounded-(--vf-button-corner) bg-(--vf-button-paper) px-5 py-3 text-center [font-family:var(--vf-button-font)] font-semibold text-(--vf-button-text)';
