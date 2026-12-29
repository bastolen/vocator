import { useNavigate } from 'react-router';

import { useUser } from '@vocator/plugin-kit/screen';
import { NoAccess, Page, toast, useWords } from '@vocator/ui-kit';

import { lastAddress } from '../list-address.ts';
import { useCloseOver } from '../over.ts';
import { ContactForm } from './contact-form.tsx';
import { contactWords } from './words.ts';

/** At `/contacts/new`. */
export function NewContact({ asPage }: { asPage?: boolean }) {
  const text = useWords(contactWords);
  const navigate = useNavigate();
  const back = lastAddress('/contacts');
  const close = useCloseOver(back);
  if (!useUser().may('contacts.edit')) {
    return (
      <Page title={text.newContact} back={back}>
        <NoAccess />
      </Page>
    );
  }
  return (
    <ContactForm
      asPage={asPage}
      back={back}
      onClose={close}
      onSaved={(id, { firstName, lastName, email, externalId }) => {
        const name = `${firstName} ${lastName}`.trim() || email || externalId;
        toast({ title: text.addedNow(`\u2068${name}\u2069`) });
        // Going back from the new contact goes to the list, and not to an empty form.
        void navigate(`/contacts/${id}`, { replace: true });
      }}
    />
  );
}
