import type { SVGProps } from 'react';

export interface DotProps {
  /** puzzled: something broke. look: something is not here. call: a start. done: it is ready. */
  pose?: 'puzzled' | 'look' | 'call' | 'done';
  /** Gives Dot a width. The height follows. */
  className?: string;
}

const arms = {
  puzzled: 'M50 106Q34 118 40 134M164 106Q176 112 174 126',
  look: 'M50 106Q34 118 40 134M164 98Q186 84 160 62L140 64',
  call: 'M50 104Q30 92 26 66M164 104Q180 92 180 76',
  done: 'M50 108Q34 118 46 132M164 106Q172 112 170 120',
};

const invitations = {
  puzzled: 'translate(154 120) rotate(14)',
  look: undefined,
  call: 'translate(158 34) rotate(8)',
  done: 'translate(150 100) rotate(-8)',
};

/** A line with round ends, in one of the colours. */
const line = (color: string, strokeWidth: number): SVGProps<SVGPathElement> => ({
  fill: 'none',
  stroke: `var(--color-${color})`,
  strokeWidth,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
});

/**
 * Dot, the dot of the logo as a small character with an invitation. It is only a drawing, so screen
 * readers skip it. Say next to it what is going on.
 *
 * This file needs nothing but the colours in theme.css, so a page outside Vocator can use it too.
 */
export function Dot({ pose = 'puzzled', className = '' }: DotProps) {
  const invitation = invitations[pose];
  return (
    <svg
      aria-hidden
      viewBox="0 0 220 200"
      className={`block h-auto shrink-0 rtl:-scale-x-100 ${className}`}
    >
      <ellipse cx="108" cy="186" rx="70" ry="7" fill="var(--color-dot-shade)" />
      <path {...line('link', 7)} d="M88 142V181H78M126 142V181H136" />
      <circle cx="107" cy="92" r="62" fill="var(--color-call)" />
      <path
        fill="var(--color-dot)"
        d="M62 134L86 122L107 146L128 122L152 134Q134 154 107 154Q80 154 62 134Z"
      />
      <Face pose={pose} />
      <path {...line('link', 7)} d={arms[pose]} />
      {invitation && (
        <g
          transform={invitation}
          stroke="light-dark(var(--color-wine), var(--color-mulberry))"
          strokeWidth="4"
          strokeLinejoin="round"
        >
          <rect width="48" height="34" rx="4" fill="light-dark(#ffffff, var(--color-plaster))" />
          <path d="M3 5L24 21L45 5" fill="none" />
        </g>
      )}
      {pose === 'done' && (
        <g transform="translate(196 98)">
          <circle r="13" fill="var(--color-success)" />
          {/* A check mark is the same from right to left, so this turns it back. */}
          <path
            {...line('on-action', 3.6)}
            className="rtl:-scale-x-100"
            d="M-5.5 .5L-1.5 4.5L6-4"
          />
        </g>
      )}
      {pose === 'puzzled' && (
        <>
          <path {...line('dot-soft', 5)} d="M2 188C14 188 12 176 24 176" />
          <rect x="24" y="167" width="18" height="18" rx="4" fill="var(--color-dot-soft)" />
          <path {...line('dot-soft', 4)} d="M43 172H50M43 180H50" />
        </>
      )}
    </svg>
  );
}

function Face({ pose }: { pose: NonNullable<DotProps['pose']> }) {
  if (pose === 'call' || pose === 'done') {
    return (
      <>
        <path {...line('ink', 5)} d="M84 84Q91 75 98 84M118 84Q125 75 132 84" />
        {pose === 'call' ? (
          <path d="M96 97H120Q119 112 108 112Q97 112 96 97Z" fill="var(--color-ink)" />
        ) : (
          <path {...line('ink', 5)} d="M97 99Q108 110 119 99" />
        )}
      </>
    );
  }
  return (
    <>
      <g transform={pose === 'look' ? 'translate(5)' : undefined}>
        <circle cx="93" cy="87" r="5.5" fill="var(--color-ink)" />
        <circle cx="125" cy="87" r="5.5" fill="var(--color-ink)" />
        <circle cx="95" cy="85" r="1.7" fill="#ffffff" />
        <circle cx="127" cy="85" r="1.7" fill="#ffffff" />
      </g>
      {pose === 'look' ? (
        <path {...line('ink', 4.5)} d="M106 106H121" />
      ) : (
        <>
          <path {...line('ink', 4.5)} d="M103 107Q109 102 116 107" />
          <path {...line('ink', 4)} d="M83 75L95 69M135 75L123 69" />
        </>
      )}
    </>
  );
}
