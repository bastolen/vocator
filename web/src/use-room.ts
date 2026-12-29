import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * How high something can be to end at the bottom of the window, and keeps the page itself from
 * scrolling. With `hasMoreBelow` the page does scroll, because nobody could reach what is below it
 * then. It is empty on a phone, and when someone zooms in so far that less than `least` is left. The
 * page then scrolls as usual, so everything stays in reach.
 */
export function useRoom({ least, hasMoreBelow }: { least: number; hasMoreBelow?: boolean }) {
  const element = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<number>();
  const measure = useCallback(() => {
    if (!element.current) {
      return;
    }
    const page = element.current.closest('[data-page]');
    const below = page ? parseFloat(getComputedStyle(page).paddingBottom) : 0;
    const top = element.current.getBoundingClientRect().top + scrollY;
    // With zoom, the height of the window can be rounded up.
    const left = Math.floor(innerHeight - top - below) - 1;
    setRoom(left >= least && matchMedia('(min-width: 640px)').matches ? left : undefined);
  }, [least]);
  // Something above it can come or go with every draw, such as a notice.
  useLayoutEffect(measure);
  useEffect(() => {
    const watch = new ResizeObserver(measure);
    watch.observe(document.body);
    addEventListener('resize', measure);
    return () => {
      watch.disconnect();
      removeEventListener('resize', measure);
    };
  }, [measure]);

  const fills = room !== undefined && !hasMoreBelow;
  // The page then cannot scroll at all, whatever is on it, see style.css.
  useLayoutEffect(() => {
    if (!fills) {
      return;
    }
    const { dataset } = document.documentElement;
    dataset.fixed = '';
    return () => {
      delete dataset.fixed;
    };
  }, [fills]);
  return { element, room };
}
