import { useState } from 'react';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  ChoiceField,
  Content,
  Dialog,
  Notice,
  TextLink,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import type { SendResult } from '../../../server/src/sending.ts';
import { newId } from '../emails/draft.ts';
import { sure } from '../sure.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { sentWords } from './sent-words.ts';
import type { OneContact } from './use-contacts.ts';

interface Listed {
  id: string;
  name: string;
  /** The newest version. Empty for an email that was never published. */
  version: number | null;
}

/** Sends a published email to one contact, after a look at what this person gets. */
export function SendEmail({
  contact,
  name,
  canEmail,
  onClose,
  onSent,
}: {
  contact: OneContact;
  name: string;
  canEmail: boolean;
  onClose: () => void;
  onSent: () => void;
}) {
  const text = useWords(sentWords);
  const own = useWords(words);
  const { may } = useUser();
  const { number } = useLanguage();
  const emails = useApi<Listed[]>('/emails');
  const [chosen, setChosen] = useState('');
  // Pressing again after an answer that got lost never sends a second one.
  const [once] = useState(newId);
  const { busy, run, problem } = useTask();
  const published = emails.data?.filter(({ version }) => version !== null) ?? [];

  const cannot = !contact.email ? text.noAddress : !canEmail && text.cannotEmail;
  if (cannot) {
    return (
      <Dialog
        open
        onClose={onClose}
        title={text.sendEmail}
        intro={cannot}
        actions={
          <>
            {contact.email && may('mail.view') && (
              <Button kind="second" to="/settings/email">
                {text.toSettings}
              </Button>
            )}
            <Button onClick={onClose}>{own.done}</Button>
          </>
        }
      />
    );
  }

  const send = async () => {
    let result: SendResult | undefined;
    const json = { email: chosen, once };
    const isDone = await run(async () => {
      result = await api<SendResult>(`/contacts/${contact.id}/emails`, { json });
    });
    if (!isDone || !result) {
      return;
    }
    const { status, problem } = result;
    const isGood = status === 'sent';
    toast({
      kind: isGood ? 'done' : status === 'failed' ? 'failed' : 'info',
      title: text.results[status](name),
      detail: problem ? text.problems[problem] : undefined,
    });
    onSent();
  };
  return (
    <Dialog
      open
      width="wide"
      onClose={onClose}
      onSubmit={send}
      title={text.sendTo(name)}
      intro={<bdi dir="ltr">{contact.email}</bdi>}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy} disabled={!chosen}>
            {text.sendNow}
          </Button>
        </>
      }
    >
      <Content {...emails} kind="form">
        {() =>
          published.length ? (
            <div className="flex flex-col gap-5">
              <ChoiceField
                label={text.email}
                hint={text.emailHint}
                error={problem}
                value={chosen}
                onChange={setChosen}
                options={published.map(({ id, name, version }) => ({
                  ...{ value: id, label: name, detail: text.version(number(sure(version))) },
                }))}
              />
              {chosen && (
                <ForContact key={chosen} email={chosen} contact={contact.id} name={name} />
              )}
            </div>
          ) : (
            <Notice title={text.nothingPublished}>
              {text.nothingPublishedText} <TextLink to="/emails">{own.emails}</TextLink>
            </Notice>
          )
        }
      </Content>
    </Dialog>
  );
}

/** What one contact gets, from the newest version. */
function ForContact({ email, contact, name }: { email: string; contact: string; name: string }) {
  const text = useWords(sentWords);
  const which = `version=newest&contact=${contact}`;
  const inbox = useApi<{ subject: string; preview: string; hides: boolean }>(
    `/emails/${email}/inbox?${which}`,
  );
  return (
    <Content {...inbox} kind="text">
      {({ subject, hides }) => (
        <>
          <ShownEmail
            subject={subject}
            title={text.previewFor(name)}
            address={`/emails/${email}/preview?${which}`}
          />
          {hides && <p className="text-small text-text-muted">{text.hides}</p>}
        </>
      )}
    </Content>
  );
}

/** An email with its subject, in a frame where nothing in it can do anything. */
export function ShownEmail({
  subject,
  title,
  address,
}: {
  subject: string;
  title: string;
  address: string;
}) {
  const text = useWords(sentWords);
  return (
    <div className="flex flex-col gap-3">
      <p>
        <span className="text-text-muted">{text.subject}: </span>
        <b className="font-semibold">
          <bdi>{subject}</bdi>
        </b>
      </p>
      <div className="overflow-x-auto rounded-card bg-surface-strong p-3">
        <iframe
          title={title}
          src={`/auth/api${address}`}
          sandbox=""
          className="mx-auto block h-[min(440px,50dvh)] w-full rounded-control bg-white"
        />
      </div>
    </div>
  );
}

interface Sent {
  name: string;
  version: number;
  to: string;
  at: string;
  subject: string;
  hides: boolean;
}

/** What a contact got before, exactly as it was then. */
export function SentEmailDialog({
  contactId,
  sent,
  onClose,
}: {
  contactId: string;
  sent: string;
  onClose: () => void;
}) {
  const text = useWords(sentWords);
  const own = useWords(words);
  const { number, date } = useLanguage();
  const path = `/contacts/${contactId}/emails/${sent}`;
  const answer = useApi<Sent>(path);
  const { data } = answer;
  return (
    <Dialog
      open
      width="wide"
      onClose={onClose}
      title={data?.name ?? text.email}
      intro={
        data && (
          <>
            {text.version(number(data.version))}, <bdi dir="ltr">{data.to}</bdi>,{' '}
            {date(data.at, { dateStyle: 'long', timeStyle: 'short' })}
          </>
        )
      }
      actions={<Button onClick={onClose}>{own.done}</Button>}
    >
      <Content {...answer} kind="text">
        {({ subject, name, hides }) => (
          <>
            <ShownEmail subject={subject} title={text.previewOf(name)} address={`${path}/html`} />
            {hides && <p className="text-small text-text-muted">{text.hides}</p>}
          </>
        )}
      </Content>
    </Dialog>
  );
}
