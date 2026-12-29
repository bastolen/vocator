import { useEffect } from 'react';

import { sure } from '../sure.ts';
import { useNewest } from '../use-newest.ts';

/** Files that someone drags from the computer or pastes. The browser has its own events for these. */

const isBusy = () => Boolean(document.querySelector('dialog[open]'));

/**
 * The files that someone pastes, or nothing when it is about text. A document or a table also gives
 * a picture of itself, and the Finder also gives the names of its files.
 */
export function pastedFiles({ files, getData }: Pick<DataTransfer, 'files' | 'getData'>) {
  const all = [...files];
  const lines = getData('text/plain')
    .split(/\r?\n/)
    .filter((line) => line.trim());
  const isName = (line: string) =>
    all.some(({ name }) => line === name || line.endsWith(`/${name}`));
  return lines.every(isName) ? all : [];
}

export function useFiles(on: {
  /** Says whether something can land here. */
  onOver: (x: number, y: number) => boolean;
  /** They are not over the email any more. */
  onLeave: () => void;
  onDrop: (files: File[], x: number, y: number) => void;
  /** Says whether it did something with them. */
  onPaste: (files: File[], target: HTMLElement) => boolean;
}) {
  const now = useNewest(on);
  useEffect(() => {
    function drag(event: DragEvent) {
      const { dataTransfer: data, clientX: x, clientY: y } = event;
      if (!data?.types.includes('Files')) {
        return;
      }
      // A field for a file does this by itself.
      if ((event.target as HTMLElement).closest?.('input[type=file]')) {
        return now.current.onLeave();
      }
      // Anywhere else, the browser would open the file in the place of Vocator.
      event.preventDefault();
      event.stopPropagation();
      const fits = !isBusy() && now.current.onOver(x, y);
      data.dropEffect = fits ? 'copy' : 'none';
      if (!fits || event.type === 'drop') {
        now.current.onLeave();
      }
      if (fits && event.type === 'drop') {
        now.current.onDrop([...data.files], x, y);
      }
    }
    function leave(event: DragEvent) {
      // Out of the window, and not only to another element.
      if (!event.relatedTarget) {
        now.current.onLeave();
      }
    }
    function paste(event: ClipboardEvent) {
      const target = event.target as HTMLElement;
      if (!event.clipboardData?.files.length || isBusy()) {
        return;
      }
      const files = pastedFiles({
        files: event.clipboardData.files,
        getData: (type) => sure(event.clipboardData).getData(type),
      });
      if (!files.length || !now.current.onPaste(files, target)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    }
    // Before Tiptap, which would do something of its own with them.
    const early = { capture: true };
    addEventListener('dragenter', drag, early);
    addEventListener('dragover', drag, early);
    addEventListener('drop', drag, early);
    addEventListener('dragleave', leave, early);
    addEventListener('paste', paste, early);
    return () => {
      removeEventListener('dragenter', drag, early);
      removeEventListener('dragover', drag, early);
      removeEventListener('drop', drag, early);
      removeEventListener('dragleave', leave, early);
      removeEventListener('paste', paste, early);
    };
  }, [now]);
}
