import { flushSync } from 'react-dom';

/**
 * Does something with what a press just put on the page, such as going to a new field. By then a menu or
 * a dialog gave the focus back to its button. This is still part of the press: an iPhone only opens its
 * keyboard then, and not after a timer or `requestAnimationFrame`.
 */
export function afterDraw(act: () => void) {
  queueMicrotask(() => {
    // Draws what was still waiting.
    flushSync(() => undefined);
    act();
  });
}
