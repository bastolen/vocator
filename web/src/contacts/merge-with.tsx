import { ArrowsMergeIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import { Button, Dialog, useWords } from '@vocator/ui-kit';

import { words } from '../words.ts';
import { ContactChoice } from './contact-choice.tsx';
import { contactWords } from './words.ts';

/** Chooses who an anonymous contact is. The next page shows both next to each other. */
export function MergeWith({
  contact,
  name,
  onClose,
}: {
  contact: { id: string };
  name: string;
  onClose: () => void;
}) {
  const text = useWords(contactWords);
  const own = useWords(words);
  const navigate = useNavigate();
  const [other, setOther] = useState<{ id: string; name: string }>();
  return (
    <Dialog
      open
      onClose={onClose}
      onSubmit={() => other && void navigate(`/contacts/merge/${other.id}/${contact.id}`)}
      icon={ArrowsMergeIcon}
      title={text.mergeWith}
      intro={text.mergeWithText(name)}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button disabled={!other}>{text.mergeNext}</Button>
        </>
      }
    >
      <ContactChoice
        label={text.mergeInto}
        placeholder={text.mergePlaceholder}
        value={other}
        onChange={setOther}
      />
    </Dialog>
  );
}
