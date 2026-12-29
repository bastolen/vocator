import { DesktopIcon, DeviceMobileIcon } from '@phosphor-icons/react';
import { useState, type ReactNode } from 'react';

import { useApi, useUser } from '@vocator/plugin-kit/screen';
import { Avatar, Card, MergeTag, Segmented, SelectField, useWords } from '@vocator/ui-kit';

import { dataFields } from '../../../server/src/email-content.ts';
import { ContactChoice } from '../contacts/contact-choice.tsx';
import { sentWords } from '../contacts/sent-words.ts';
import { sure } from '../sure.ts';
import { fillIn, nameOf, type Content, type Email, type Part, type Person } from './draft.ts';
import { inboxAddress, type Shown, type Width } from './preview.tsx';
import { senderOf } from './sender.tsx';
import { emailWords } from './words.ts';

/** What people see before they open the email. It changes while someone writes. */
export function InboxCard({
  email,
  revision,
  content,
}: {
  email: Email;
  revision: string;
  content: Content;
}) {
  const text = useWords(emailWords);
  const { may } = useUser();
  const [width, setWidth] = useState<Width>('phone');
  const [person, setPerson] = useState<Shown>('tags');
  const [contact, setContact] = useState<{ id: string; name: string }>();
  const { subject, preview } = content;
  const sender = senderOf(email, content);
  const from = sender?.name || sender?.address || text.sender;
  const lines = (person: Person | 'tags') => ({
    subject: <Words parts={subject} person={person} />,
    preview: <Words parts={preview} person={person} />,
  });
  return (
    <section aria-label={text.inTheInbox}>
      <Card quiet className="flex flex-col gap-4 shadow-[0_0_0_1px_var(--color-line)]">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-subheading font-semibold">{text.inTheInbox}</h2>
          <span className="shrink-0 *:w-auto!">
            <Segmented
              iconsOnly
              label={text.width}
              value={width}
              onChange={setWidth}
              options={[
                { value: 'computer', label: text.computer, icon: DesktopIcon },
                { value: 'phone', label: text.phone, icon: DeviceMobileIcon },
              ]}
            />
          </span>
        </div>
        <div className="divide-y divide-line overflow-clip rounded-card bg-surface shadow-panel">
          {person === 'contact' && contact ? (
            <ForContact {...{ email, revision, width, from }} contact={contact.id} />
          ) : (
            <Row
              {...{ width, from }}
              {...lines(
                person === 'tags' || person === 'contact'
                  ? 'tags'
                  : { ...email.people[person], ...(person === 'sample' && dataFields(content)) },
              )}
            />
          )}
          <Other width={width} sizes={['w-2/5', 'w-4/5', 'w-3/5']} />
          <Other width={width} sizes={['w-1/3', 'w-2/3', 'w-3/4']} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <span aria-hidden className="text-small text-text-muted">
            {text.shownWith}
          </span>
          <div className="w-56 min-w-0 grow sm:grow-0">
            <SelectField
              hideLabel
              label={text.shownWith}
              value={person}
              onChange={(person) => setPerson(person as Shown)}
              options={[
                { value: 'tags', label: text.tagsOnly },
                ...(may('contacts.view') ? [{ value: 'contact', label: text.aContact }] : []),
                { value: 'sample', label: text.sample(nameOf(email.people.sample)) },
                { value: 'nobody', label: text.nobody },
              ]}
            />
          </div>
        </div>
        {person === 'contact' && (
          <ContactChoice
            label={text.contact}
            placeholder={text.findContact}
            value={contact}
            onChange={setContact}
          />
        )}
      </Card>
    </section>
  );
}

/** Only the server knows the details of a contact, and which ones to hide. */
function ForContact({
  email,
  revision,
  contact,
  ...row
}: {
  email: Email;
  revision: string;
  contact: string;
  width: Width;
  from: string;
}) {
  const sent = useWords(sentWords);
  const text = useWords(emailWords);
  const { data, state } = useApi<{ subject: string; preview: string; hides: boolean }>(
    inboxAddress(email.id, 'draft', revision, contact),
  );
  if (state === 'failed') {
    return <p className="p-4 text-small text-danger">{text.inboxFailed}</p>;
  }
  return (
    <div aria-busy={!data}>
      <Row {...row} subject={data?.subject ?? '…'} preview={data?.preview} />
      {/* The dots stand for something here too. */}
      {data?.hides && `${data.subject}${data.preview}`.includes('••••') && (
        <p className="px-4 pb-3 text-small text-text-muted">{sent.hides}</p>
      )}
    </div>
  );
}

function Row({
  width,
  from,
  subject,
  preview,
}: {
  width: Width;
  from: string;
  subject: ReactNode;
  preview: ReactNode;
}) {
  const text = useWords(emailWords);
  const now = <span className="shrink-0 text-small text-link">{text.now}</span>;
  if (width === 'computer') {
    return (
      <div className="flex items-center gap-3 px-4 py-3 text-small">
        <b className="w-24 shrink-0 truncate font-semibold">
          <bdi>{from}</bdi>
        </b>
        <p className="min-w-0 grow truncate">
          <b className="font-semibold">
            <bdi>{subject}</bdi>
          </b>{' '}
          <bdi className="text-text-muted">{preview}</bdi>
        </p>
        {now}
      </div>
    );
  }
  return (
    <div className="flex gap-3 p-4">
      <Avatar name={from} size={38} />
      <div className="min-w-0 grow">
        <div className="flex items-baseline justify-between gap-3">
          <b className="truncate font-semibold">
            <bdi>{from}</bdi>
          </b>
          {now}
        </div>
        <p className="line-clamp-2 text-small font-semibold wrap-anywhere">
          <bdi>{subject}</bdi>
        </p>
        <p className="line-clamp-2 text-small wrap-anywhere text-text-muted">
          <bdi>{preview}</bdi>
        </p>
      </div>
    </div>
  );
}

/** The line in an inbox. Merge tags stand out, as in the fields. */
function Words({ parts, person }: { parts: Part[]; person: Person | 'tags' }) {
  if (person !== 'tags') {
    return fillIn(parts, person);
  }
  return parts.map((part, index) =>
    // eslint-disable-next-line react/no-array-index-key -- The same one can be there twice, and it has no state.
    part.type === 'text' ? part.text : <MergeTag key={index}>{fillIn([part], 'tags')}</MergeTag>,
  );
}

/** Another email in the inbox, without words. */
function Other({ width, sizes }: { width: Width; sizes: string[] }) {
  const line = (size: string) => (
    <span key={size} className={`h-2 rounded-full bg-surface-strong ${size}`} />
  );
  if (width === 'computer') {
    return (
      <div aria-hidden className="flex items-center gap-3 px-4 py-4 max-sm:hidden">
        <span className="w-24 shrink-0">{line('block w-16')}</span>
        <span className="flex grow">{line(sure(sizes[1]))}</span>
      </div>
    );
  }
  return (
    <div aria-hidden className="flex gap-3 p-4 max-sm:hidden">
      <span className="size-[38px] shrink-0 rounded-full bg-surface-strong" />
      <span className="flex grow flex-col gap-2.5 pt-1.5">{sizes.map(line)}</span>
    </div>
  );
}
