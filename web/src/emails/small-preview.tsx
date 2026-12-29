import { useEffect, useRef, useState } from 'react';

import { cx } from '@vocator/ui-kit';

import { sure } from '../sure.ts';

/**
 * A template or a pattern as the server makes it, but small. Like the preview of an email, nothing in
 * it can do anything. It loads when it comes into view. The browser can wait for that too, but it
 * already starts far away, so with 30 of them it would load all.
 */
export function SmallPreview({
  src,
  name,
  large,
}: {
  src: string;
  name: string;
  /** For a part of an email, which has less in it. */
  large?: boolean;
}) {
  const place = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some(({ isIntersecting }) => isIntersecting)) {
        return;
      }
      setSeen(true);
      observer.disconnect();
    });
    observer.observe(sure(place.current));
    return () => observer.disconnect();
  }, []);
  return (
    <span ref={place} className="absolute inset-0">
      {seen && (
        <iframe
          title={name}
          src={src}
          sandbox=""
          tabIndex={-1}
          // Wide enough for the layout of a computer, also on a phone.
          className={cx(
            'absolute start-0 top-0 origin-top-left bg-white rtl:origin-top-right',
            large ? 'size-[300%] scale-[calc(1/3)]' : 'size-[400%] scale-25',
          )}
        />
      )}
    </span>
  );
}
