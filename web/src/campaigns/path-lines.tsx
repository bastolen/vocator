import { useLayoutEffect, useRef, useState } from 'react';

import { sure } from '../sure.ts';
import { useNewest } from '../use-newest.ts';

/** A line on the canvas, from the end of one element to the start of another. */
export interface Way {
  from: string;
  to: string;
  /** The path goes on at a step of another path. */
  joins?: boolean;
  /** How wide the line is, when it says how many people took it. */
  width?: number;
}

interface Drawn extends Way {
  path: string;
}

/** The color of the stream of people in a live campaign, also on wine. */
const flowStroke = 'stroke-[light-dark(#e3c3cf,#a83a6c)] in-data-[surface=wine]:stroke-[#a83a6c]';
export const flowFill = 'bg-[light-dark(#e3c3cf,#a83a6c)] in-data-[surface=wine]:bg-[#a83a6c]';

const findIn = (canvas: HTMLElement, name: string) =>
  canvas.querySelector<HTMLElement>(`[data-point="${name}"]`);

/**
 * Draws the lines of the paths. Where the steps are is up to the browser, so this looks at where they
 * came, in the element around it. A step where another path goes on moves until it is after the end of that path.
 */
export function PathLines({ ways }: { ways: Way[] }) {
  const own = useRef<SVGSVGElement>(null);
  const [drawn, setDrawn] = useState<Drawn[]>([]);
  const now = useNewest(ways);
  const shape = JSON.stringify(ways);

  useLayoutEffect(() => {
    const element = sure(sure(own.current).parentElement);
    function draw() {
      const ways = now.current;
      const rtl = getComputedStyle(element).direction === 'rtl';
      /** From the side where the campaign starts. */
      const boxOf = (name: string) => {
        const point = findIn(element, name);
        if (!point) {
          return;
        }
        const around = element.getBoundingClientRect();
        const { left, right, top, height } = point.getBoundingClientRect();
        const start = rtl ? around.right - right : left - around.left;
        return { point, start, end: start + right - left, middle: top - around.top + height / 2 };
      };
      const joins = ways.filter(({ joins }) => joins);
      for (const point of element.querySelectorAll<HTMLElement>('[data-moved]')) {
        point.style.width = '';
        delete point.dataset.moved;
      }
      // Moving one step can also move the end of another path. There are no circles, so it stops.
      for (let round = 0, moves = true; moves && round <= joins.length; round++) {
        moves = false;
        for (const { from, to } of joins) {
          const [end, target] = [boxOf(from), boxOf(to)];
          if (!end || !target) {
            continue;
          }
          const missing = end.end + 48 - target.start;
          if (missing < 1) {
            continue;
          }
          // The line in front of it gets longer.
          const line = sure(target.point.closest('li')).firstElementChild as HTMLElement;
          line.style.width = `${line.offsetWidth + missing}px`;
          line.dataset.moved = '';
          moves = true;
        }
      }
      const { width } = element.getBoundingClientRect();
      const at = (start: number) => Math.round(rtl ? width - start : start);
      setDrawn(
        ways.flatMap((way) => {
          const [one, other] = [boxOf(way.from), boxOf(way.to)];
          if (!one || !other) {
            return [];
          }
          const half = (one.end + other.start) / 2;
          const path = `M${at(one.end)} ${one.middle}C${at(half)} ${one.middle} ${at(half)} ${other.middle} ${at(other.start)} ${other.middle}`;
          return [{ ...way, path }];
        }),
      );
    }
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(element);
    return () => observer.disconnect();
  }, [shape, now]);

  return (
    <svg
      ref={own}
      aria-hidden
      className="pointer-events-none absolute inset-0 size-full overflow-visible"
    >
      {drawn.map(({ from, to, joins, path, width = 2 }) => (
        <path
          key={`${from} ${to}`}
          d={path}
          fill="none"
          strokeWidth={width}
          strokeDasharray={joins ? '5 4' : undefined}
          className={width > 2 ? flowStroke : 'stroke-control-border/60'}
        />
      ))}
    </svg>
  );
}
