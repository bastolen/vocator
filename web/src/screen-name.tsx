import { useEffect, useState } from 'react';

/**
 * Says the name of a screen aloud when it opens. The browser only does that for a page it loads
 * itself, and the name often comes a moment later than the screen, together with what is on it.
 */
export function ScreenName() {
  const [name, setName] = useState('');
  useEffect(() => {
    let wait: ReturnType<typeof setTimeout>;
    const read = () => {
      clearTimeout(wait);
      // The focus moves to the new screen too. What a screen reader says about that would cut this off.
      wait = setTimeout(() => setName(document.title.replace(/(^| \| )Vocator$/, '')), 500);
    };
    read();
    const watcher = new MutationObserver(read);
    watcher.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => {
      clearTimeout(wait);
      watcher.disconnect();
    };
  }, []);
  return (
    <p role="status" className="sr-only">
      {name}
    </p>
  );
}
