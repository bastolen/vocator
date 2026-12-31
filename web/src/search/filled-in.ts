import { useEffect, useState } from 'react';

let filled: { to: string; value: string } | undefined;

/**
 * Remembers what the form at this address starts with. It is not in the address or the history,
 * because the browser would keep it.
 */
export const fillIn = (to: string, value: string) => {
  filled = { to, value };
};

/** What the form at this address starts with, once. It is empty when someone just opened it. */
export function useFilledIn(to: string) {
  const [value] = useState(() => (filled?.to === to ? filled.value : ''));
  useEffect(() => {
    filled = undefined;
  }, []);
  return value;
}
