import { ArrowSquareOutIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { api } from '@vocator/plugin-kit/screen';
import { Button, Dialog, Field, Glyph, TextLink, toast, useWords } from '@vocator/ui-kit';

import { addressProblem, mostAddress } from '../../../server/src/page-content.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { pageWords } from './words.ts';

/** The part of an address after the domain. Capitals and spaces become what they have to be. */
export function AddressField({
  value,
  problem,
  autoFocus,
  onChange,
}: {
  value: string;
  /** What the server says about it. */
  problem?: string;
  autoFocus?: boolean;
  onChange: (value: string) => void;
}) {
  const text = useWords(pageWords);
  const { errors } = useWords(words);
  const wrong = value && addressProblem(value);
  return (
    <Field
      label={text.address}
      hint={
        <>
          {text.addressHint}
          {value && (
            <span className="block wrap-anywhere">
              {text.addressIs(`\u2066${location.origin}/${value}\u2069`)}
            </span>
          )}
        </>
      }
      // Halfway a word, the last character can be one that has to be in between.
      error={wrong && !/^[a-z0-9/-]*[/-]$/.test(value) ? errors[wrong] : problem}
      dir="ltr"
      autoComplete="off"
      autoCapitalize="none"
      spellCheck={false}
      height={44}
      maxLength={mostAddress}
      autoFocus={autoFocus}
      required
      value={value}
      onChange={({ target }) =>
        onChange(target.value.toLowerCase().replace(/^\/+/, '').replace(/\s+/g, '-'))
      }
    />
  );
}

/** Gives a page another address, without publishing it again. */
export function AddressDialog({
  id,
  address,
  published,
  onClose,
  onDone,
}: {
  id: string;
  address: string;
  published: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const text = useWords(pageWords);
  const own = useWords(words);
  const [value, setValue] = useState(address);
  const { busy, run, problem, clear } = useTask();
  const save = () =>
    run(async () => {
      await api(`/pages/${id}/address`, { method: 'PUT', json: { address: value } });
      if (value !== address) {
        toast({ title: text.moved });
      }
      onDone();
    });
  return (
    <Dialog
      large
      open
      onClose={onClose}
      onSubmit={save}
      title={text.changeAddress}
      intro={published ? text.moveLive : text.moveDraft}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{text.changeAddress}</Button>
        </>
      }
    >
      <AddressField
        autoFocus
        value={value}
        problem={problem}
        onChange={(value) => {
          clear();
          setValue(value);
        }}
      />
    </Dialog>
  );
}

/** Where visitors find a page. It is only a link when there is something to see. */
export function PageLink({ url, address }: { url: string | false; address: string }) {
  const text = useWords(pageWords);
  const shown = (
    <bdi dir="ltr" className="wrap-anywhere">
      /{address}
    </bdi>
  );
  if (!url) {
    return <span className="text-text-muted">{shown}</span>;
  }
  return (
    <TextLink alone to={url} target="_blank" rel="noreferrer">
      {shown}
      <Glyph icon={ArrowSquareOutIcon} size={14} className="ms-1 inline-block align-[-2px]" />
      <span className="sr-only">, {text.newTab}</span>
    </TextLink>
  );
}
