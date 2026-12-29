import { useState } from 'react';

import { Button, Code, Dialog, toast, useWords } from '@vocator/ui-kit';

import { words } from '../words.ts';

/** What the server gives after an invitation, or for a new password. */
export interface NewLink {
  id: string;
  link: string;
  emailed: boolean;
}

/**
 * Puts a link on the clipboard, to pass on to someone. Not every browser allows that, so otherwise the
 * dialog shows it. Render that dialog on the screen.
 */
export function usePassOn() {
  const text = useWords(words);
  const [link, setLink] = useState<string>();
  const close = () => setLink(undefined);

  async function passOn(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      toast({ title: text.linkCopied, detail: text.linkWorks });
    } catch {
      setLink(link);
    }
  }

  const dialog = (
    <Dialog
      width="medium"
      open={Boolean(link)}
      onClose={close}
      title={text.passOnLink}
      intro={text.linkWorks}
      actions={<Button onClick={close}>{text.done}</Button>}
    >
      <Code>{link ?? ''}</Code>
    </Dialog>
  );
  return { passOn, dialog };
}
