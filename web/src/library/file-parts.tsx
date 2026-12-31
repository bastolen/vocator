import { ArrowSquareOutIcon, FilePdfIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import {
  Button,
  Code,
  cx,
  Dialog,
  Glyph,
  TextLink,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import type { LibraryFile } from '../pictures/use-upload.ts';
import { words } from '../words.ts';
import { libraryWords } from './words.ts';

/** Keeps a name from mixing up the direction of the sentence around it, as `<bdi>` does. */
export const isolate = (name: string) => `\u2068${name}\u2069`;

/** What a file looks like, which says nothing by itself. */
export function Preview({
  file: { type, path },
  className,
}: {
  file: Pick<LibraryFile, 'type' | 'path'>;
  className?: string;
}) {
  return (
    <span
      className={cx(
        'flex shrink-0 items-center justify-center overflow-hidden rounded-control bg-surface-strong',
        className,
      )}
    >
      {type === 'pdf' ? (
        <Glyph icon={FilePdfIcon} size={24} className="text-text-muted" />
      ) : (
        <img src={path} alt="" loading="lazy" className="size-full object-scale-down" />
      )}
    </span>
  );
}

/** Such as "184 kB". */
export function useSize() {
  const { number } = useLanguage();
  return (bytes: number) => {
    const kilobytes = Math.max(1, Math.round(bytes / 1024));
    return kilobytes < 1000
      ? number(kilobytes, { style: 'unit', unit: 'kilobyte' })
      : number(kilobytes / 1024, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 1 });
  };
}

/** Opens the file. A long random address gets shorter to read, and stays whole when someone copies it. */
export function FileLink({ path }: { path: string }) {
  const text = useWords(libraryWords);
  return (
    <TextLink
      alone
      to={path}
      reloadDocument
      target="_blank"
      rel="noreferrer"
      className="inline-flex max-w-full items-center gap-1"
    >
      <bdi dir="ltr" className="truncate">
        {path}
      </bdi>
      <Glyph icon={ArrowSquareOutIcon} size={14} />
      <span className="sr-only">, {text.newTab}</span>
    </TextLink>
  );
}

/** Not every browser allows copying, so otherwise the dialog shows the address. */
export function useCopyAddress() {
  const text = useWords(libraryWords);
  const own = useWords(words);
  const [address, setAddress] = useState<string>();
  const close = () => setAddress(undefined);
  async function copy(address: string) {
    try {
      await navigator.clipboard.writeText(address);
      toast({ title: text.copied });
    } catch {
      setAddress(address);
    }
  }
  const dialog = (
    <Dialog
      width="medium"
      open={address !== undefined}
      onClose={close}
      title={text.copyYourself}
      actions={<Button onClick={close}>{own.done}</Button>}
    >
      <Code>{address ?? ''}</Code>
    </Dialog>
  );
  return { copy, dialog };
}
