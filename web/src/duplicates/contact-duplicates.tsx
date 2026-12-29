import { useEffect, useRef } from 'react';

import type { Contact } from '@vocator/plugin-kit/screen';
import { Avatar, List, ListItem, Section, TextLink, useWords } from '@vocator/ui-kit';

import { useNameOf, type AboutContacts } from '../contacts/use-contacts.ts';
import { sure } from '../sure.ts';
import { usePossibleDuplicates, useReasons } from './use-duplicates.ts';
import { duplicateWords } from './words.ts';

/** Who may be the same person, on the page of a contact. Nothing when there is nobody. */
export function ContactDuplicates({ contact, about }: { contact: Contact; about?: AboutContacts }) {
  const text = useWords(duplicateWords);
  const nameOf = useNameOf();
  const explain = useReasons(about?.fields);
  const { data, reload } = usePossibleDuplicates(1, contact.id);
  // After a change, others can be the same.
  const seen = useRef(contact);
  useEffect(() => {
    if (seen.current !== contact) {
      reload();
    }
    seen.current = contact;
  }, [contact, reload]);
  if (!data?.total) {
    return null;
  }
  return (
    <Section
      title={text.possible}
      actions={
        <TextLink to={`/contacts/duplicates?contact=${contact.id}`}>{text.compare}</TextLink>
      }
    >
      <List>
        {data.pairs.slice(0, 5).map(({ contacts, reasons }) => {
          const other = sure(contacts.find(({ id }) => id !== contact.id));
          return (
            <ListItem
              key={other.id}
              to={`/contacts/${other.id}`}
              before={<Avatar name={nameOf(other)} size={40} />}
              title={nameOf(other)}
              detail={explain(reasons).join('. ')}
            />
          );
        })}
      </List>
    </Section>
  );
}
