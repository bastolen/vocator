import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { send, type LibraryFile } from '../pictures/use-upload.ts';
import { useNewest } from '../use-newest.ts';

/** A picture that someone pasted or dropped, on its way to the block with this id. */
export interface Upload {
  id: string;
  file: File;
  /** Whether the block is only there for this picture. */
  isNew: boolean;
}

/** Uploads pictures one after another, and stops when the editor goes away. */
export function usePictures(on: {
  onDone: (upload: Upload, picture: LibraryFile) => void;
  onFailed: (upload: Upload, error: unknown) => void;
  /** These did not get there. */
  onStop: (left: Upload[]) => void;
}) {
  /** How far each one is, from 0 to 1. */
  const [uploads, setUploads] = useState<ReadonlyMap<string, number>>(new Map());
  const queue = useRef<Upload[]>([]);
  const request = useRef<XMLHttpRequest>(undefined);
  const now = useNewest(on);
  // A layout effect, so the draft hears about it before it saves for the last time.
  useLayoutEffect(
    () => () => {
      const left = queue.current;
      queue.current = [];
      request.current?.abort();
      if (left.length) {
        now.current.onStop(left);
      }
    },
    [now],
  );
  useEffect(() => {
    // The browser asks whether someone is sure.
    const ask = (event: BeforeUnloadEvent) => queue.current.length && event.preventDefault();
    addEventListener('beforeunload', ask);
    return () => removeEventListener('beforeunload', ask);
  }, []);

  const show = (id: string, part?: number) =>
    setUploads((before) => {
      const next = new Map(before);
      if (part === undefined) {
        next.delete(id);
      } else {
        next.set(id, part);
      }
      return next;
    });

  async function start(added: Upload[]) {
    const isBusy = queue.current.length > 0;
    queue.current = [...queue.current, ...added];
    for (const { id } of added) {
      show(id, 0);
    }
    if (isBusy) {
      return;
    }
    while (queue.current.length) {
      const [upload] = queue.current as [Upload];
      try {
        const picture = await send(
          upload.file,
          (part) => show(upload.id, part),
          (sent) => (request.current = sent),
        );
        now.current.onDone(upload, picture);
      } catch (error) {
        now.current.onFailed(upload, error);
      }
      show(upload.id);
      queue.current = queue.current.slice(1);
    }
  }
  return { uploads, start };
}
