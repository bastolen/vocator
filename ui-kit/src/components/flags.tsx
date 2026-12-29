import type { ReactNode } from 'react';

/** Where the stars are: nine rows of six and five in turn. */
const stars = Array.from({ length: 50 }, (_, star) => {
  const pair = Math.floor(star / 11);
  const place = star % 11;
  const odd = place > 5;
  return {
    x: (odd ? place - 6 : place) * 2 + (odd ? 2 : 1),
    y: (pair * 2 + (odd ? 2 : 1)) * 1.077,
  };
});

/** Simple drawings in a box of 30 by 20. Windows has no flags among its emoji. */
const flags: Record<string, ReactNode> = {
  en: (
    <>
      <path fill="#fff" d="M0 0h30v20H0z" />
      <path
        stroke="#b22234"
        strokeWidth={20 / 13}
        d={[0, 2, 4, 6, 8, 10, 12].map((stripe) => `M0 ${((stripe + 0.5) * 20) / 13}h30`).join('')}
      />
      <path fill="#3c3b6e" d="M0 0h12v10.77H0z" />
      {stars.map(({ x, y }) => (
        <circle key={`${x} ${y}`} cx={x} cy={y} r={0.4} fill="#fff" />
      ))}
    </>
  ),
  nl: (
    <>
      <path fill="#fff" d="M0 0h30v20H0z" />
      <path fill="#ae1c28" d="M0 0h30v6.67H0z" />
      <path fill="#21468b" d="M0 13.33h30V20H0z" />
    </>
  ),
};

/** The flag that goes with a language. It only helps to find it: the name next to it says which. */
export function Flag({ language }: { language: string }) {
  return (
    <svg
      viewBox="0 0 30 20"
      aria-hidden
      className="h-3.5 w-[21px] shrink-0 rounded-[3px] shadow-[0_0_0_1px_var(--color-line)]"
    >
      {flags[language]}
    </svg>
  );
}
