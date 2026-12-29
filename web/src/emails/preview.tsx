import { CodeIcon, DesktopIcon, DeviceMobileIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Code,
  Content,
  Dialog,
  Row,
  Segmented,
  SelectField,
  Stack,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { dataFields } from '../../../server/src/email-content.ts';
import { ContactChoice } from '../contacts/contact-choice.tsx';
import { sentWords } from '../contacts/sent-words.ts';
import { usePhone } from '../use-phone.ts';
import { useQuickTask } from '../use-task.ts';
import { words } from '../words.ts';
import { fillIn, nameOf, type Content as Written, type Email, type Person } from './draft.ts';
import { emailWords } from './words.ts';

/** A version by its id, or the draft. */
export const isDraft = (which: string) => which === 'draft';

/** What someone can choose from to look at. */
export function useVersions({ versions }: Email) {
  const text = useWords(emailWords);
  const { number } = useLanguage();
  return [
    { value: 'draft', label: text.draft },
    ...versions.map((version) => ({
      value: version.id,
      label: text.version(number(version.number)),
      detail: version.note || undefined,
    })),
  ];
}

const addressOf = (id: string, page: string, which: string, more: Record<string, string> = {}) =>
  `/emails/${id}/${page}?${new URLSearchParams({ ...(!isDraft(which) && { version: which }), ...more })}`;

export type Width = 'computer' | 'phone';
export type Shown = 'tags' | 'contact' | 'sample' | 'nobody';

/**
 * The email in a frame, as the server makes it. It has its own address and headers. Nothing in it
 * can do anything: no scripts, no forms, and no links that open.
 */
export function Frame({
  email,
  which,
  revision,
  person,
  contact,
  width,
}: {
  email: Email;
  which: string;
  /** The draft that was saved last, so the frame loads again after a change. */
  revision: string;
  /** `tags` shows the merge tags themselves. */
  person: keyof Email['people'] | 'tags';
  /** The id of a contact, which wins from `person`. */
  contact?: string;
  width: Width;
}) {
  const text = useWords(emailWords);
  const label = useVersions(email).find(({ value }) => value === which)?.label ?? '';
  const address = addressOf(email.id, 'preview', which, {
    ...(contact ? { contact } : { person }),
    ...(isDraft(which) && { revision }),
  });
  return (
    <div className="overflow-x-auto rounded-card bg-surface-strong p-3">
      <iframe
        key={address}
        title={text.previewOf(label)}
        src={`/auth/api${address}`}
        sandbox=""
        className="mx-auto block h-[640px] rounded-control bg-white"
        // An email is as wide as a computer from 480 pixels on, so on a phone this scrolls.
        style={
          width === 'phone' ? { width: 375, maxWidth: '100%' } : { width: '100%', minWidth: 660 }
        }
      />
    </div>
  );
}

/** What someone sees before they open the email. */
export function Inbox({
  subject,
  preview,
  person,
}: Pick<Written, 'subject' | 'preview'> & { person: Person | 'tags' }) {
  const text = useWords(emailWords);
  const line = fillIn(preview, person);
  return (
    <div>
      <p>
        <span className="text-text-muted">{text.subject}: </span>
        <b className="font-semibold">
          <bdi>{fillIn(subject, person)}</bdi>
        </b>
      </p>
      {line && (
        <p>
          <span className="text-text-muted">{text.previewLine}: </span>
          <bdi>{line}</bdi>
        </p>
      )}
    </div>
  );
}

/** Where the server says what the inbox of a contact shows. */
export const inboxAddress = (id: string, which: string, revision: string, contact: string) =>
  addressOf(id, 'inbox', which, { contact, ...(isDraft(which) && { revision }) });

/** The same for a contact. Only the server knows the details, and which ones to hide. */
function InboxOf({
  id,
  which,
  revision,
  contact,
}: {
  id: string;
  which: string;
  revision: string;
  contact: string;
}) {
  const answer = useApi<{ subject: string; preview: string; hides: boolean }>(
    inboxAddress(id, which, revision, contact),
  );
  const sent = useWords(sentWords);
  const words = (text: string) => [{ type: 'text' as const, text }];
  return (
    <Content {...answer} kind="text">
      {({ subject, preview, hides }) => (
        <>
          <Inbox subject={words(subject)} preview={words(preview)} person={{}} />
          {hides && <p className="mt-1 text-small text-text-muted">{sent.hides}</p>}
        </>
      )}
    </Content>
  );
}

/**
 * The email as people get it: with the merge tags, an example or a contact filled in, and on a
 * computer or a phone.
 */
export function Preview({
  email,
  content,
  revision,
  which,
  onWhich,
}: {
  email: Email;
  /** The draft as it is now. */
  content: Written;
  revision: string;
  which: string;
  onWhich: (which: string) => void;
}) {
  const text = useWords(emailWords);
  const phone = usePhone();
  const versions = useVersions(email);
  const [person, setPerson] = useState<Shown>('tags');
  const [contact, setContact] = useState<{ id: string; name: string }>();
  const [width, setWidth] = useState<Width>(phone ? 'phone' : 'computer');
  const { may } = useUser();
  // Until someone chose a contact, there is nobody to fill in.
  const known = person === 'contact' ? 'tags' : person;
  const { sample } = email.people;
  const shown = email.versions.find(({ id }) => id === which) ?? content;
  return (
    <Stack>
      <div className="flex flex-wrap items-end gap-4 *:min-w-0">
        <div className="w-52 max-sm:w-full">
          <SelectField label={text.shown} options={versions} value={which} onChange={onWhich} />
        </div>
        <div className="w-72 max-sm:w-full">
          <SelectField
            label={text.shownFor}
            value={person}
            onChange={(person) => setPerson(person as Shown)}
            options={[
              { value: 'tags', label: text.mergeTags },
              ...(may('contacts.view') ? [{ value: 'contact', label: text.aContact }] : []),
              { value: 'sample', label: text.sample(nameOf(sample)) },
              { value: 'nobody', label: text.nobody },
            ]}
          />
        </div>
        {person === 'contact' && (
          <div className="w-72 max-sm:w-full">
            <ContactChoice
              label={text.contact}
              placeholder={text.findContact}
              value={contact}
              onChange={setContact}
            />
          </div>
        )}
        <Segmented
          label={text.width}
          value={width}
          onChange={setWidth}
          options={[
            { value: 'computer', label: text.computer, icon: DesktopIcon },
            { value: 'phone', label: text.phone, icon: DeviceMobileIcon },
          ]}
        />
        <CopyHtml id={email.id} which={which} />
      </div>
      {person === 'contact' && contact ? (
        <InboxOf {...{ id: email.id, which, revision, contact: contact.id }} />
      ) : (
        <Inbox
          {...shown}
          person={
            known === 'tags'
              ? known
              : { ...email.people[known], ...(known === 'sample' && dataFields(content)) }
          }
        />
      )}
      <Frame
        {...{ email, which, revision, person: known, width }}
        contact={person === 'contact' ? contact?.id : undefined}
      />
    </Stack>
  );
}

function CopyHtml({ id, which }: { id: string; which: string }) {
  const text = useWords(emailWords);
  const { done } = useWords(words);
  const quickly = useQuickTask();
  const [shown, setShown] = useState<string>();
  const copy = () =>
    quickly(async () => {
      const { html } = await api<{ html: string }>(addressOf(id, 'html', which));
      try {
        await navigator.clipboard.writeText(html);
        toast({ title: text.htmlCopied, detail: text.htmlCopiedText });
      } catch {
        // Not every browser allows it.
        setShown(html);
      }
    });
  return (
    <Row>
      <Button kind="second" icon={CodeIcon} onClick={copy}>
        {text.copyHtml}
      </Button>
      <Dialog
        open={shown !== undefined}
        onClose={() => setShown(undefined)}
        title={text.htmlOf}
        intro={text.htmlCopiedText}
        width="wide"
        actions={<Button onClick={() => setShown(undefined)}>{done}</Button>}
      >
        <Code>{shown ?? ''}</Code>
      </Dialog>
    </Row>
  );
}
