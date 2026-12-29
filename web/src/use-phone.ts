import { useSyncExternalStore } from 'react';

const narrow = matchMedia('(width < 40rem)');
const wide = matchMedia('(width >= 64rem)');

const useMatch = (query: MediaQueryList) =>
  useSyncExternalStore(
    (listener) => {
      query.addEventListener('change', listener);
      return () => query.removeEventListener('change', listener);
    },
    () => query.matches,
  );

/** Whether the screen is as narrow as a phone. For small differences, use `max-sm:` instead. */
export const usePhone = () => useMatch(narrow);

/** Whether `lg:` counts, for when the order of what is on the screen depends on it. */
export const useWide = () => useMatch(wide);
