import { useEffect } from 'react';

/**
 * Keeps the field someone types in above the keyboard of a phone. Safari only moves a page that is
 * longer than the screen, and otherwise leaves the field behind the keyboard.
 */
export function useFieldAboveKeyboard() {
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) {
      return;
    }
    let wasOpen = false;
    const look = () => {
      // Zooming in makes it smaller too. The bars of the browser are less high than any keyboard.
      const hidden = document.documentElement.clientHeight - view.height * view.scale;
      const isOpen = hidden > 150;
      if (isOpen && !wasOpen) {
        document.activeElement?.scrollIntoView({ block: 'center' });
      }
      wasOpen = isOpen;
    };
    view.addEventListener('resize', look);
    return () => view.removeEventListener('resize', look);
  }, []);
}
