import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test } from 'vitest';

import { afterDraw } from '@vocator/ui-kit';

let stop = () => {};
afterEach(() => stop());

function Rows() {
  const [isOpen, setOpen] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          afterDraw(() => field.current?.focus());
        }}
      >
        Add
      </button>
      {isOpen && <input ref={field} aria-label="New" />}
    </>
  );
}

test('goes to a new field during the press, because an iPhone only opens its keyboard then', async () => {
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  stop = () => {
    root.unmount();
    place.remove();
  };
  flushSync(() => root.render(<Rows />));
  place.querySelector('button')?.click();
  // Before any timer or frame.
  await Promise.resolve();
  await Promise.resolve();
  expect(document.activeElement?.ariaLabel).toBe('New');
});
