import { useEffect, useRef } from 'react';

let shown: string | undefined;

/** For a screen without the menu: its title in the tab, and the heading that gets the focus. */
export function useScreenTitle(title: string) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    document.title = `${title} | Vocator`;
    // On the next screen, start reading at its title instead of at a button that is gone.
    if (shown && shown !== title) {
      heading.current?.focus();
    }
    shown = title;
  }, [title]);
  return heading;
}
