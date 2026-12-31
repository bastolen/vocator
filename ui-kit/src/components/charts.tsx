import { useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';

import { cx } from './base.tsx';
import { useLanguage, useText } from './language.tsx';
import { sure } from './sure.ts';

export interface BarsProps {
  /** Says what the chart shows, in one sentence. Read aloud instead of the picture. */
  label: string;
  bars: { label: string; value: number }[];
  /** A dotted line, such as what you may send that day. One value per bar. */
  limit?: number[];
  /** The bar to look at. The last one when left out. */
  highlight?: number;
  height?: number;
}

/** A number per day or per hour. */
export function Bars({ label, bars, limit, highlight = bars.length - 1, height = 180 }: BarsProps) {
  const text = useText();
  const { number } = useLanguage();
  const top = Math.max(1, ...bars.map((bar) => bar.value), ...(limit ?? []));
  const step = 100 / bars.length;
  const y = (value: number) => height - (value / top) * (height - 4);
  return (
    <figure aria-label={label} className="m-0">
      <svg
        width="100%"
        height={height}
        viewBox={`0 0 100 ${height}`}
        preserveAspectRatio="none"
        role="presentation"
        className="block overflow-visible rtl:-scale-x-100"
      >
        {bars.map((bar, index) => (
          <rect
            // eslint-disable-next-line react/no-array-index-key -- The same one can be there twice, and it has no state.
            key={index}
            x={index * step + step * 0.18}
            width={step * 0.64}
            y={y(bar.value)}
            height={height - y(bar.value)}
            className={index === highlight ? 'fill-link' : 'fill-bar'}
          >
            <title>{`${bar.label}: ${number(bar.value)}`}</title>
          </rect>
        ))}
        {limit && (
          <path
            d={limit
              .map(
                (value, index) =>
                  `${index ? 'L' : 'M'}${index * step} ${y(value)}H${(index + 1) * step}`,
              )
              .join('')}
            fill="none"
            className="stroke-text-muted"
            strokeWidth="2"
            strokeDasharray="2 4"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
      <figcaption className="flex justify-between border-t border-line pt-1.5 text-small text-text-muted">
        <span>{bars[0]?.label}</span>
        <span>{bars.at(-1)?.label}</span>
      </figcaption>
      <details className="mt-1 text-small">
        <summary className="w-max rounded-tag py-1 text-link">{text.showNumbers}</summary>
        <table className="mt-1 w-full max-w-xs text-start">
          <tbody>
            {bars.map((bar, index) => (
              // eslint-disable-next-line react/no-array-index-key -- The same one can be there twice, and it has no state.
              <tr key={index} className="border-t border-line">
                <th scope="row" className="py-1 font-normal">
                  {bar.label}
                </th>
                <td className="py-1 text-end font-semibold">{number(bar.value)}</td>
                {limit && (
                  <td className="py-1 text-end text-text-muted">
                    {text.outOfLimit(number(limit[index] ?? 0))}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

export interface LineNumbers {
  /** What the numbers are, such as "People". */
  title: string;
  /** One for each period. */
  values: number[];
}

export interface LineProps {
  /** Says what the chart shows, in one sentence. */
  label: string;
  /** Every hour, day, week or month, from old to new, the way people read it. */
  periods: string[];
  /** One to six lines on the same scale. The first is the one to look at. */
  lines: LineNumbers[];
  height?: number;
  /** Moments that explain a change, such as something that was sent. */
  marks?: LineMark[];
  /** Fills what is under the first line. */
  area?: boolean;
  /** Leaves out what each line is. Then the page says it, with a `LineSample`. */
  hideNames?: boolean;
  /** Also names a few periods between the first and the last one. */
  ticks?: boolean;
  /** The number stays the same until it changes, so the line goes up and down in steps. */
  steps?: boolean;
  /** Names each line where it ends. In a narrow place, the names are above the chart. */
  namesAtEnd?: boolean;
  /**
   * The periods that matter, when there are many in which nothing changed. The arrow keys and the
   * table skip the others.
   */
  stops?: number[];
}

export interface LineMark {
  /** Which period it is in. */
  at: number;
  title: string;
  detail: string;
}

/** A few round numbers from the least to the most, with zero always among them. */
function roundNumbers(least: number, most: number) {
  const rough = Math.max(1, (most - least) / 4);
  const ten = 10 ** Math.floor(Math.log10(rough));
  const step = ten * sure([1, 2, 5, 10].find((size) => size * ten >= rough));
  const first = Math.floor(least / step);
  const count = Math.max(1, Math.ceil(most / step) - first);
  return Array.from({ length: count + 1 }, (_, index) => (first + index) * step);
}

/** Where the names of lines go, in pixels, so none is on top of another one. */
function spread(places: number[], height: number, room: number) {
  const order = places
    .map((_, index) => index)
    .toSorted((a, b) => sure(places[a]) - sure(places[b]));
  const spreadOut = [...places];
  let least = 0;
  for (const index of order) {
    least = Math.max(least, sure(places[index]));
    spreadOut[index] = least;
    least += room;
  }
  // What came too low pushes the others up again.
  let most = height;
  for (const index of order.toReversed()) {
    most = Math.min(most, sure(spreadOut[index]));
    spreadOut[index] = most;
    most -= room;
  }
  return spreadOut;
}

/** The least number of pixels between two names. */
const nameRoom = 20;
/** The most lines that `Line` can tell apart. */
export const mostLines = 6;
/** Each line has its own pattern too, for whoever cannot tell the colors apart. */
const looks = [
  { line: 'stroke-link', dot: 'bg-link', width: 3 },
  { line: 'stroke-line-second', dot: 'bg-line-second', width: 2, dashes: '7 4' },
  { line: 'stroke-line-third', dot: 'bg-line-third', width: 2.5, dashes: '0.1 5' },
  { line: 'stroke-line-fourth', dot: 'bg-line-fourth', width: 2, dashes: '2 5' },
  { line: 'stroke-line-fifth', dot: 'bg-line-fifth', width: 2, dashes: '8 5 0.1 5' },
  { line: 'stroke-line-sixth', dot: 'bg-line-sixth', width: 2, dashes: '10 4 0.1 4 0.1 4' },
];
type Look = (typeof looks)[number];

function Stroke({ look, path }: { look: Look; path: string }) {
  return (
    <path
      d={path}
      fill="none"
      className={look.line}
      strokeWidth={look.width}
      strokeDasharray={look.dashes}
      strokeLinecap="round"
      strokeLinejoin="round"
      vectorEffect="non-scaling-stroke"
    />
  );
}

function Sample({ look }: { look: Look }) {
  return (
    <svg aria-hidden width="26" height="8" className="shrink-0">
      <Stroke look={look} path="M2 4H24" />
    </svg>
  );
}

/** How a line of `Line` looks: 0 for the first one. */
export function LineSample({ line }: { line: number }) {
  return <Sample look={sure(looks[line])} />;
}

/** How a number changes, with other numbers that explain why or that go with it. */
export function Line({
  label,
  periods,
  lines,
  height = 240,
  marks: moments = [],
  area,
  hideNames,
  ticks,
  steps,
  namesAtEnd,
  stops,
}: LineProps) {
  const text = useText();
  const { number } = useLanguage();
  const [here, setHere] = useState<number>();
  const last = periods.length - 1;
  if (last < 0) {
    return null;
  }
  const x = (index: number) => (last ? (100 * index) / last : 100);
  const all = lines.flatMap(({ values }) => values);
  const marks = roundNumbers(Math.min(0, ...all), Math.max(0, ...all));
  const [low, high] = [sure(marks[0]), sure(marks.at(-1))];
  const y = (value: number) => 100 - (100 * (value - low)) / (high - low);
  const longest = number(low).length > number(high).length ? low : high;
  const useful = stops?.length ? stops : periods.map((_, at) => at);
  const shown = here ?? last;
  const marksAt = (period: number) =>
    moments.filter(({ at }) => at === period).map(({ title, detail }) => `${title}, ${detail}`);
  const pathOf = (values: number[]) =>
    values
      .map((one, at) =>
        at && steps ? `H${x(at)}V${y(one)}` : `${at ? 'L' : 'M'}${x(at)} ${y(one)}`,
      )
      .join('');
  const names = namesAtEnd
    ? spread(
        lines.map(({ values }) => (height * y(values[last] ?? 0)) / 100),
        height,
        nameRoom,
      )
    : [];

  function point(event: PointerEvent<HTMLElement>) {
    const { left, right, width } = event.currentTarget.getBoundingClientRect();
    const isMirrored = getComputedStyle(event.currentTarget).direction === 'rtl';
    const part = (isMirrored ? right - event.clientX : event.clientX - left) / width;
    setHere(Math.round(Math.min(1, Math.max(0, part)) * last));
  }
  /** The arrow keys, Home and End go along the points of the chart. Escape hides the values. */
  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    const isMirrored = getComputedStyle(event.currentTarget).direction === 'rtl';
    const later = isMirrored ? 'ArrowLeft' : 'ArrowRight';
    const earlier = isMirrored ? 'ArrowRight' : 'ArrowLeft';
    const { key } = event;
    if (key === 'Escape') {
      return setHere(undefined);
    }
    let next;
    if (key === later || key === 'ArrowUp') {
      next = useful.find((at) => at > shown) ?? shown;
    } else if (key === earlier || key === 'ArrowDown') {
      next = useful.findLast((at) => at < shown) ?? shown;
    } else if (key === 'Home') {
      [next] = useful;
    } else if (key === 'End') {
      next = useful.at(-1);
    } else {
      return;
    }
    event.preventDefault();
    setHere(next);
  }

  return (
    <figure aria-label={label} className={cx('m-0', namesAtEnd && '@container')}>
      <div
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={shown}
        aria-valuetext={[
          periods[shown],
          ...marksAt(shown),
          ...lines.map(({ title, values }) => `${title}: ${number(values[shown] ?? 0)}`),
        ].join(', ')}
        onKeyDown={onKeyDown}
        onFocus={() => setHere((here) => here ?? last)}
        onBlur={() => setHere(undefined)}
        className={cx(
          'grid touch-pan-y grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 rounded-control text-small text-text-muted',
          namesAtEnd && '@min-[480px]:grid-cols-[auto_minmax(0,1fr)_auto]',
        )}
      >
        {!hideNames && (
          <div
            className={cx(
              'col-start-2 flex flex-wrap gap-x-5 pb-3',
              namesAtEnd && '@min-[480px]:hidden',
            )}
          >
            {lines.map(({ title }, index) => (
              <span key={title} className="flex items-center gap-2 text-text">
                <Sample look={sure(looks[index])} />
                {title}
              </span>
            ))}
          </div>
        )}
        {moments.length > 0 && <LineMarks marks={moments} count={periods.length} place={x} />}
        <div className="relative col-start-1 text-end tabular-nums" style={{ height }}>
          {/* Makes room for the longest one. */}
          <span className="invisible">{number(longest)}</span>
          {marks.map((mark) => (
            <span
              key={mark}
              className="absolute end-0 -translate-y-1/2"
              style={{ top: `${y(mark)}%` }}
            >
              <bdi>{number(mark)}</bdi>
            </span>
          ))}
        </div>
        <div
          className="relative"
          style={{ height }}
          onPointerMove={point}
          onPointerDown={point}
          onPointerLeave={({ pointerType }) => pointerType === 'mouse' && setHere(undefined)}
        >
          {marks.map((mark) => (
            <span
              key={mark}
              className={cx(
                'absolute inset-x-0 border-t',
                // Zero is no longer at the bottom then.
                mark === 0 && low < 0 ? 'border-control-border' : 'border-line',
              )}
              style={{ top: `${y(mark)}%` }}
            />
          ))}
          {moments.map(({ at }, index) => (
            <span
              // eslint-disable-next-line react/no-array-index-key -- The same one can be there twice, and it has no state.
              key={index}
              className="absolute inset-y-0 border-s border-dashed border-control-border"
              style={{ insetInlineStart: `${x(at)}%` }}
            />
          ))}
          {here !== undefined && (
            <span
              className="absolute inset-y-0 border-s border-text-muted"
              style={{ insetInlineStart: `${x(here)}%` }}
            />
          )}
          <svg
            width="100%"
            height="100%"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 overflow-visible rtl:-scale-x-100"
          >
            {area && last > 0 && (
              <path
                d={`${pathOf(sure(lines[0]).values)}L100 ${y(0)}L0 ${y(0)}Z`}
                className="fill-link/8 forced-colors:hidden"
              />
            )}
            {lines.map(({ values }, index) => (
              // eslint-disable-next-line react/no-array-index-key -- The same one can be there twice, and it has no state.
              <Stroke key={index} look={sure(looks[index])} path={pathOf(values)} />
            ))}
          </svg>
          {lines.map(({ values }, index) => {
            // The first line shows where it is now. The others when they have a name there, or when there
            // is no line yet.
            if (here === undefined && index > 0 && last > 0 && !namesAtEnd) {
              return null;
            }
            return (
              <span
                // eslint-disable-next-line react/no-array-index-key -- The same one can be there twice, and it has no state.
                key={index}
                className={cx(
                  'absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-surface rtl:translate-x-1/2',
                  sure(looks[index]).dot,
                )}
                style={{ insetInlineStart: `${x(shown)}%`, top: `${y(values[shown] ?? 0)}%` }}
              />
            );
          })}
          {here !== undefined && (
            <span
              className="pointer-events-none absolute top-0 z-10 w-max max-w-56 rounded-control bg-float px-3 py-2 text-text shadow-float"
              style={
                x(here) > 50
                  ? { insetInlineEnd: `${102 - x(here)}%` }
                  : { insetInlineStart: `${x(here) + 2}%` }
              }
            >
              <span className="block pb-1 text-text-muted">{periods[here]}</span>
              {lines.map(({ title, values }, index) => (
                <span key={title} className="flex items-center gap-2">
                  <Sample look={sure(looks[index])} />
                  <span className="grow pe-3">{title}</span>
                  <b className="font-semibold tabular-nums">
                    <bdi>{number(values[here] ?? 0)}</bdi>
                  </b>
                </span>
              ))}
            </span>
          )}
        </div>
        {namesAtEnd && (
          <div
            className="relative col-start-3 hidden max-w-32 @min-[480px]:block"
            style={{ height }}
          >
            {lines.map(({ title }, index) => (
              <span key={title}>
                {/* Makes room for the longest one. */}
                <span className="invisible block h-0 truncate">{title}</span>
                <span
                  className="absolute inset-x-0 -translate-y-1/2 truncate text-text"
                  style={{ top: names[index] }}
                >
                  {title}
                </span>
              </span>
            ))}
          </div>
        )}
        {ticks && last > 3 ? (
          <Ticks periods={periods} place={x} />
        ) : (
          <div className="col-start-2 flex justify-between gap-4 pt-2">
            <span>{last > 0 && periods[0]}</span>
            <span className="text-end">{periods[last]}</span>
          </div>
        )}
      </div>
      <details className="mt-1 text-small">
        <summary className="w-max rounded-tag py-1 text-link">{text.showNumbers}</summary>
        <div tabIndex={0} role="region" aria-label={label} className="max-h-72 overflow-y-auto">
          <table className="mt-1 w-full max-w-lg text-start">
            <thead>
              <tr className="text-text-muted">
                <th scope="col" className="py-1 text-start font-normal">
                  {text.moment}
                </th>
                {lines.map(({ title }) => (
                  <th key={title} scope="col" className="py-1 ps-4 text-end font-normal">
                    {title}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {/* The newest first. */}
              {useful
                .map((at) => (
                  <tr key={at} className="border-t border-line">
                    <th scope="row" className="py-1 text-start font-normal">
                      {periods[at]}
                      {marksAt(at).map((mark) => (
                        <span key={mark} className="block text-text-muted">
                          {mark}
                        </span>
                      ))}
                    </th>
                    {lines.map(({ title, values }, index) => (
                      <td
                        key={title}
                        className={cx(
                          'py-1 ps-4 text-end tabular-nums',
                          index === 0 && 'font-semibold',
                        )}
                      >
                        <bdi>{number(values[at] ?? 0)}</bdi>
                      </td>
                    ))}
                  </tr>
                ))
                .toReversed()}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

/** What happened, above the line of its moment. Where there is no room, the newest one stays. */
function LineMarks({
  marks,
  count,
  place,
}: {
  marks: LineMark[];
  count: number;
  place: (at: number) => number;
}) {
  const places = marks.map(({ at }) => at);
  const [small, large] = [0.45, 0.22].map((part) => marksWithRoom(places, count, count * part));
  return (
    <div aria-hidden className="@container relative col-start-2 h-11">
      {marks.map(({ at, title, detail }, index) => (
        <span
          // eslint-disable-next-line react/no-array-index-key -- The same one can be there twice, and it has no state.
          key={index}
          className={cx(
            'absolute bottom-1 max-w-[39cqw] @min-[600px]:max-w-[21cqw]',
            isAtEnd(at, count) && 'text-end',
            sure(small).includes(at) ? 'block' : 'hidden',
            sure(large).includes(at) ? '@min-[600px]:block' : '@min-[600px]:hidden',
          )}
          style={
            isAtEnd(at, count)
              ? { insetInlineEnd: `${100 - place(at)}%` }
              : { insetInlineStart: `${place(at)}%` }
          }
        >
          <span className="block truncate font-semibold text-text">{title}</span>
          <span className="block truncate">{detail}</span>
        </span>
      ))}
    </div>
  );
}

/** About six periods, or three where it is narrow. */
function Ticks({ periods, place }: { periods: string[]; place: (at: number) => number }) {
  const last = periods.length - 1;
  const step = Math.ceil(last / 6);
  const shown = periods.map((_, at) => at).filter((at) => at % step === 0);
  return (
    <div className="@container relative col-start-2 h-7">
      {shown.map((at, index) => (
        <span
          key={at}
          className={cx(
            'absolute top-2 whitespace-nowrap',
            // The first and the last one stay inside the chart.
            index > 0 && place(at) < 97 && '-translate-x-1/2 rtl:translate-x-1/2',
            index % 2 === 1 && '@max-[600px]:hidden',
          )}
          style={place(at) < 97 ? { insetInlineStart: `${place(at)}%` } : { insetInlineEnd: 0 }}
        >
          {periods[at]}
        </span>
      ))}
    </div>
  );
}

/** Compares a few things. The longest bar is the largest number. */
export function Ranking({
  label,
  items,
}: {
  label: string;
  items: { label: string; value: number; highlight?: boolean }[];
}) {
  const { number } = useLanguage();
  const top = Math.max(1, ...items.map((item) => item.value));
  return (
    <ul aria-label={label} className="flex flex-col gap-3">
      {items.map((item) => (
        <li
          key={item.label}
          className="grid grid-cols-[minmax(0,1fr)_1.4fr_auto] items-center gap-4"
        >
          <span className="truncate">{item.label}</span>
          <span className="h-2 rounded-[2px] bg-surface-strong">
            <span
              className={cx(
                'block h-full min-w-0.5 rounded-[2px]',
                item.highlight ? 'bg-link' : 'bg-bar',
              )}
              style={{ width: `${(100 * item.value) / top}%` }}
            />
          </span>
          <b className="min-w-10 text-end font-semibold">{number(item.value)}</b>
        </li>
      ))}
    </ul>
  );
}

/** One dot per person, or per group of people. Only for people. */
export function PeopleDots({
  label,
  filled,
  open = 0,
  called,
  perRow = 20,
  size = 11,
}: {
  label: string;
  /** People we know, or who did it. */ filled: number;
  /** The others. */ open?: number;
  /** The one dot to look at, counted from 0. */ called?: number;
  perRow?: number;
  size?: number;
}) {
  const total = filled + open;
  const pitch = size * 1.55;
  const columns = Math.min(perRow, total);
  return (
    <svg
      role="img"
      aria-label={label}
      width={columns * pitch}
      height={Math.ceil(total / perRow) * pitch}
      className="block max-w-full rtl:-scale-x-100"
    >
      {Array.from({ length: total }, (_, index) => {
        const isCalled = index === called;
        return (
          <circle
            key={index}
            cx={(index % perRow) * pitch + pitch / 2}
            cy={Math.floor(index / perRow) * pitch + pitch / 2}
            r={isCalled ? size * 0.7 : index < filled ? size / 2 : size / 2 - 0.75}
            strokeWidth="1.5"
            className={
              isCalled
                ? 'fill-call'
                : index < filled
                  ? 'fill-link'
                  : 'fill-none stroke-[light-dark(#a93a6c,#c2527f)]'
            }
          />
        );
      })}
    </svg>
  );
}

export interface DailyDotsProps {
  /** Says what the chart shows, in one sentence. Read aloud instead of the picture. */
  label: string;
  /** From old to new. */
  days: { label: string; people: number }[];
  /** What the numbers are, such as "New contacts". For the table. */
  title: string;
  /** How many people a dot is. Take it from `peoplePerDot`, and say it in words near the chart. */
  perDot: number;
  /** The labels under the chart, by the place of the day. The last day always has one. */
  ticks: number[];
  /** What happened on a day that is not in the dots, such as an import. */
  marks?: { day: number; title: string; detail: string }[];
  /** Makes the last dot of the last day coral, for the person who came last. */
  called?: boolean;
}

const dotsPerRow = 3;
const dotRows = 8;
/** The space for a dot. The dot itself is smaller. */
const dotSpace = 13;
const daySpace = 45;

/** A round number of people for each dot, so the busiest day still fits. */
export function peoplePerDot(people: number[]) {
  const most = Math.max(1, ...people) / (dotsPerRow * dotRows);
  if (most <= 1) {
    return 1;
  }
  const ten = 10 ** Math.floor(Math.log10(most));
  return ten * sure([1, 2, 5, 10].find((size) => size * ten >= most));
}

/**
 * Which marks have room for their words, when those are as wide as this many days. The last one goes
 * first. The words never lie over the line of another mark.
 */
function marksWithRoom(marks: number[], days: number, width: number) {
  const taken: [number, number][] = [];
  return marks.toReversed().filter((day) => {
    const place: [number, number] = isAtEnd(day, days) ? [day - width, day] : [day, day + width];
    const isFree =
      marks.every((other) => other === day || other <= place[0] || other >= place[1]) &&
      taken.every(([start, end]) => end <= place[0] || start >= place[1]);
    if (isFree) {
      taken.push(place);
    }
    return isFree;
  });
}

/** Then the words are before the line, because there is no room after it. */
const isAtEnd = (day: number, days: number) => day > days * 0.6;

/** How many people came each day, with a dot for each person or for each group of people. */
export function DailyDots({
  label,
  days,
  title,
  perDot,
  ticks,
  marks = [],
  called,
}: DailyDotsProps) {
  const text = useText();
  const { number } = useLanguage();
  const count = days.length;
  const last = count - 1;
  const height = dotRows * dotSpace;
  const dotsOf = (people: number) => Math.ceil(people / perDot);
  const places = marks.map(({ day }) => day);
  const [small, middle, large] = [11, 6, 4].map((width) => marksWithRoom(places, count, width));
  return (
    <figure aria-label={label} className="@container m-0">
      <div className={cx('relative', marks.length > 0 && 'pt-14')}>
        {marks.map(({ day, title, detail }) => {
          const above = (100 * Math.ceil(dotsOf(sure(days[day]).people) / dotsPerRow)) / dotRows;
          return (
            <div
              key={day}
              aria-hidden
              className="absolute inset-y-0"
              style={{ insetInlineStart: `${(100 * (day + 0.5)) / count}%` }}
            >
              {/* Stops just above the dots of its day. */}
              <span
                className="absolute top-0 border-s border-dashed border-control-border"
                style={{ bottom: `calc((100% - 3.5rem) * ${above / 100} + 8px)` }}
              />
              <span
                className={cx(
                  'absolute top-0 w-max text-small text-text-muted',
                  isAtEnd(day, count) ? 'end-2.5 text-end' : 'start-2.5',
                  sure(small).includes(day) ? 'block' : 'hidden',
                  sure(middle).includes(day) ? '@min-[600px]:block' : '@min-[600px]:hidden',
                  sure(large).includes(day) ? '@min-[900px]:block' : '@min-[900px]:hidden',
                )}
              >
                <span className="block font-semibold text-text">{title}</span>
                {detail}
              </span>
            </div>
          );
        })}
        <svg
          viewBox={`0 0 ${count * daySpace} ${height}`}
          role="presentation"
          className="block h-auto w-full overflow-visible rtl:-scale-x-100"
        >
          {days.map(({ label, people }, day) => (
            // eslint-disable-next-line react/no-array-index-key -- The same one can be there twice, and it has no state.
            <g key={day}>
              <title>{`${label}: ${number(people)}`}</title>
              {/* Also gives the empty space of the day the title. */}
              <rect x={day * daySpace} width={daySpace} height={height} fill="transparent" />
              {Array.from({ length: dotsOf(people) }, (_, dot) => (
                <circle
                  key={dot}
                  cx={
                    day * daySpace +
                    (daySpace - dotsPerRow * dotSpace) / 2 +
                    ((dot % dotsPerRow) + 0.5) * dotSpace
                  }
                  cy={height - (Math.floor(dot / dotsPerRow) + 0.5) * dotSpace}
                  r="5"
                  className={
                    called && day === last && dot === dotsOf(people) - 1
                      ? 'fill-call forced-colors:fill-[Highlight]'
                      : 'fill-link forced-colors:fill-[CanvasText]'
                  }
                />
              ))}
            </g>
          ))}
        </svg>
      </div>
      <figcaption
        aria-hidden
        className="relative mt-1 h-7 border-t border-line text-small text-text-muted"
      >
        {ticks
          .filter((day) => day < last)
          .map((day) => (
            <span
              key={day}
              className="absolute top-1.5"
              style={{ insetInlineStart: `${(100 * day) / count}%` }}
            >
              {sure(days[day]).label}
            </span>
          ))}
        <span className="absolute end-0 top-1.5 font-semibold text-text">{days[last]?.label}</span>
      </figcaption>
      <details className="text-small">
        <summary className="w-max rounded-tag py-1 text-link">{text.showNumbers}</summary>
        <div tabIndex={0} role="region" aria-label={label} className="max-h-72 overflow-y-auto">
          <table className="mt-1 w-full max-w-lg text-start">
            <thead>
              <tr className="text-text-muted">
                <th scope="col" className="py-1 text-start font-normal">
                  {text.moment}
                </th>
                <th scope="col" className="py-1 ps-4 text-end font-normal">
                  {title}
                </th>
              </tr>
            </thead>
            <tbody>
              {/* The newest first. */}
              {days
                .map(({ label, people }, day) => (
                  // eslint-disable-next-line react/no-array-index-key -- The same one can be there twice, and it has no state.
                  <tr key={day} className="border-t border-line">
                    <th scope="row" className="py-1 text-start font-normal">
                      {label}
                      {marks
                        .filter((mark) => mark.day === day)
                        .map(({ title, detail }) => (
                          <span key={title} className="block text-text-muted">
                            {title}: {detail}
                          </span>
                        ))}
                    </th>
                    <td className="py-1 ps-4 text-end align-top font-semibold">{number(people)}</td>
                  </tr>
                ))
                .toReversed()}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

/** A very small line in a list. Put the numbers next to it, because it only shows the direction. */
export function Trend({
  values,
  width = 112,
  height = 30,
}: {
  /** From old to new. */
  values: number[];
  width?: number;
  height?: number;
}) {
  const low = Math.min(...values);
  const high = Math.max(...values);
  const room = 5;
  const x = (at: number) =>
    values.length > 1 ? room + (at / (values.length - 1)) * (width - 2 * room) : width - room;
  // One that stays the same is in the middle.
  const y = (value: number) =>
    high === low
      ? height / 2
      : height - room - ((value - low) / (high - low)) * (height - 2 * room);
  return (
    <svg width={width} height={height} aria-hidden className="shrink-0 rtl:-scale-x-100">
      <path
        d={values.map((value, at) => `${at ? 'L' : 'M'}${x(at)} ${y(value)}`).join('')}
        fill="none"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="stroke-link"
      />
      {values.length > 0 && (
        <circle cx={x(values.length - 1)} cy={y(sure(values.at(-1)))} r="4" className="fill-link" />
      )}
    </svg>
  );
}

export interface FlowStep {
  /** How many people came here. */
  people: number;
  next?: FlowStep[];
}

/** The shape of a campaign: the thicker the line, the more people. A draft is a thin line with open squares. */
export function Flow({
  label,
  start,
  draft,
  height = 90,
}: {
  label: string;
  start: FlowStep;
  draft?: boolean;
  height?: number;
}) {
  const width = 600;
  const gap = 12;
  const depth = (step: FlowStep): number => 1 + Math.max(0, ...(step.next ?? []).map(depth));
  const ends = (step: FlowStep): number =>
    step.next?.length ? step.next.reduce((sum, next) => sum + ends(next), 0) : 1;
  const across = (width - (draft ? 14 : 5)) / Math.max(1, depth(start) - 1);
  const scale = (height - gap * (ends(start) - 1)) / Math.max(1, start.people);
  const thickness = (step: FlowStep) => (draft ? 2 : Math.max(1.5, step.people * scale));
  const room = (step: FlowStep): number =>
    Math.max(
      draft ? 12 : thickness(step),
      (step.next ?? []).reduce((sum, next) => sum + room(next), 0) +
        gap * Math.max(0, (step.next?.length ?? 0) - 1),
    );

  const lines: ReactNode[] = [];
  const marks: ReactNode[] = [];
  function draw(step: FlowStep, x: number, top: number) {
    const middle = top + room(step) / 2;
    const own = thickness(step);
    marks.push(
      draft ? (
        <rect
          key={marks.length}
          x={x + 1}
          y={middle - 6}
          width="12"
          height="12"
          rx="3"
          className="fill-surface stroke-link"
          strokeWidth="2"
        />
      ) : (
        <rect
          key={marks.length}
          x={x}
          y={middle - own / 2}
          width="5"
          height={own}
          rx="1.5"
          className="fill-[light-dark(#8e1b4f,#f8cfc6)]"
        />
      ),
    );
    const next = step.next ?? [];
    let from = middle - next.reduce((sum, child) => sum + thickness(child), 0) / 2;
    let childTop =
      middle -
      (next.reduce((sum, child) => sum + room(child), 0) + gap * Math.max(0, next.length - 1)) / 2;
    for (const child of next) {
      const size = thickness(child);
      const y1 = from + size / 2;
      const y2 = childTop + room(child) / 2;
      const x1 = x + (draft ? 7 : 5);
      const x2 = x + across + (draft ? 7 : 0);
      const half = (x1 + x2) / 2;
      lines.push(
        <path
          key={lines.length}
          d={`M${x1} ${y1}C${half} ${y1} ${half} ${y2} ${x2} ${y2}`}
          fill="none"
          strokeWidth={size}
          className={draft ? 'stroke-control-border' : 'stroke-[light-dark(#c07898,#b8487b)]'}
        />,
      );
      draw(child, x + across, childTop);
      from += size;
      childTop += room(child) + gap;
    }
  }
  // A draft with many paths needs more room than a line. The line around a square needs some too.
  const high = draft ? Math.max(height, room(start) + 4) : height;
  draw(start, 0, (high - room(start)) / 2);

  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${width} ${high}`}
      className="block h-auto w-full overflow-visible rtl:-scale-x-100"
    >
      {lines}
      {marks}
    </svg>
  );
}
