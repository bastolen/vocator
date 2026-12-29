import { CopyIcon } from '@phosphor-icons/react';

import { IconButton, toast, useWords } from '@vocator/ui-kit';

import { contactWords } from './words.ts';

/** The ID of a contact in Vocator, to find it again in an import, another system or the address. */
export function VocatorId({ id }: { id: string }) {
  const text = useWords(contactWords);
  async function copy() {
    try {
      await navigator.clipboard.writeText(id);
      toast({ title: text.idCopied });
    } catch {
      // Not every browser allows it. Selecting the ID by hand always works.
      toast({ title: text.idNotCopied, kind: 'info' });
    }
  }
  return (
    <span className="flex items-center gap-1 text-small text-text-muted">
      <span>
        {text.vocatorId}{' '}
        <bdi dir="ltr" className="select-all">
          {id}
        </bdi>
      </span>
      <IconButton icon={CopyIcon} label={text.copyId} onClick={copy} />
    </span>
  );
}
