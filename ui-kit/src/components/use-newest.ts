import { useInsertionEffect, useRef } from 'react';

/**
 * The newest value, for work that starts later, such as a listener or a timer. It changes when React
 * shows the new value, before any other effect. So do not read it while drawing.
 */
export function useNewest<T>(value: T) {
  const newest = useRef(value);
  useInsertionEffect(() => {
    newest.current = value;
  });
  return newest;
}
