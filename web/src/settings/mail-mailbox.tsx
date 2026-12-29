import { useState } from 'react';

import { api, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Details,
  Dialog,
  Field,
  Notice,
  Section,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import type { Mailbox as Saved, Service } from './mail-data.ts';
import { Code, technical } from './mail-parts.tsx';
import { portNumber, securityNames, ServerFields, serverOf } from './mail-service-form.tsx';
import { mailboxWords } from './mailbox-words.ts';

/** The usual port for each. */
const ports = { tls: 993, starttls: 143 };

/** The mailbox where the emails of a mail server come back. Vocator reads it to know who they were for. */
export function Mailbox({
  service,
  mailbox,
  reload,
}: {
  service: Service;
  mailbox: Saved;
  reload: () => void;
}) {
  const text = useWords(mailboxWords);
  const general = useWords(words);
  const { date, locale } = useLanguage();
  const { may } = useUser();
  const [open, setOpen] = useState<'form' | 'delete'>();
  const { saved, broken, inEnv, env, checkedAt, heardAt, problem } = mailbox;
  const canEdit = may('mail.edit') && !inEnv;
  const moment = (at: string) => date(at, { dateStyle: 'long', timeStyle: 'short' });
  const onClose = () => setOpen(undefined);
  const isThere = Boolean(saved) || broken;

  return (
    <div className="border-t border-line pt-7">
      <Section title={text.title} intro={text.intro}>
        {inEnv && <Notice>{general.fromEnv(new Intl.ListFormat(locale).format(env))}</Notice>}
        {broken && (
          <Notice tone="bad" title={text.broken}>
            {text.brokenText}
          </Notice>
        )}
        {saved && problem && checkedAt && (
          <Notice tone="bad" title={text.failed(moment(checkedAt))}>
            {general.errors[`mailbox-${problem}`]}
          </Notice>
        )}
        {saved && (
          <>
            <Details
              items={[
                { name: text.address, value: <Code>{saved.address}</Code> },
                { name: general.server, value: <Code>{saved.host}</Code> },
                { name: general.port, value: <Code>{saved.port}</Code> },
                {
                  name: general.security,
                  value: saved.local ? (
                    general.serverLocal
                  ) : (
                    <Code>{securityNames[saved.security]}</Code>
                  ),
                },
                { name: general.username, value: <Code>{saved.user}</Code> },
                { name: general.password, value: general.passwordSet },
              ]}
            />
            {!(problem && checkedAt) && (
              <p>{checkedAt ? text.checked(moment(checkedAt)) : text.notChecked}</p>
            )}
            {heardAt && <p>{text.heard(moment(heardAt))}</p>}
          </>
        )}
        {!isThere && <p>{text.none}</p>}
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <Button kind="second" onClick={() => setOpen('form')}>
              {isThere ? text.change : text.add}
            </Button>
            {isThere && (
              <Button kind="quiet" onClick={() => setOpen('delete')}>
                {text.remove}
              </Button>
            )}
          </div>
        )}
      </Section>
      {open === 'form' && <MailboxForm {...{ service, mailbox, reload, onClose }} />}
      {open === 'delete' && <RemoveMailbox {...{ service, reload, onClose }} />}
    </div>
  );
}

interface DialogOf {
  service: Service;
  reload: () => void;
  onClose: () => void;
}

function MailboxForm({ service, mailbox, reload, onClose }: DialogOf & { mailbox: Saved }) {
  const text = useWords(mailboxWords);
  const general = useWords(words);
  const { saved, version } = mailbox;
  const [address, setAddress] = useState(saved?.address ?? '');
  const [server, setServer] = useState(() => serverOf(saved, ports));
  const { busy, run, error, problem, clear } = useTask();
  const at = (code: string) => (error?.code === code ? problem : undefined);
  const isAtField = ['bad-bounce-address', 'imap-host', 'password-needed', 'mailbox-user'].some(at);

  async function save() {
    const typed = { ...server, port: portNumber(server, ports) };
    const reason = { text: general.reasonMail, action: general.save };
    const isSaved = await run(() =>
      api(`/mail/services/${service.id}/mailbox`, {
        ...{ method: 'PUT', json: { address, typed, version }, reason },
      }),
    );
    if (!isSaved) {
      return;
    }
    toast({ title: text.saved });
    reload();
    onClose();
  }

  return (
    <Dialog
      open
      onClose={onClose}
      onSubmit={() => void save()}
      title={saved ? text.change : text.add}
      intro={text.formIntro}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {general.cancel}
          </Button>
          <Button busy={busy}>{general.save}</Button>
        </>
      }
    >
      {problem && !isAtField && <Notice tone="bad" title={problem} />}
      <Field
        {...technical}
        label={text.address}
        hint={text.addressHint}
        maxLength={320}
        required
        value={address}
        error={at('bad-bounce-address')}
        onChange={(event) => {
          setAddress(event.target.value.trim());
          clear();
        }}
      />
      <ServerFields
        server={server}
        saved={saved}
        ports={ports}
        texts={{
          server: text.serverHint,
          user: text.userHint,
          ...{ tls: text.tls, starttls: text.starttls },
        }}
        needsLogin
        at={(code) => at(code === 'host' ? 'imap-host' : code)}
        onChange={(change) => {
          setServer((before) => ({ ...before, ...change }));
          clear();
        }}
      />
    </Dialog>
  );
}

function RemoveMailbox({ service, reload, onClose }: DialogOf) {
  const text = useWords(mailboxWords);
  const general = useWords(words);
  const { busy, run, problem } = useTask();

  async function remove() {
    const reason = { text: general.reasonMail, action: text.remove };
    const path = `/mail/services/${service.id}/mailbox`;
    if (!(await run(() => api(path, { method: 'DELETE', reason })))) {
      return;
    }
    toast({ title: text.removed });
    reload();
    onClose();
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={text.removeTitle}
      intro={text.removeText}
      tone="bad"
      actions={
        <>
          <Button kind="second" onClick={onClose}>
            {general.cancel}
          </Button>
          <Button kind="danger" busy={busy} onClick={() => void remove()}>
            {text.remove}
          </Button>
        </>
      }
    >
      {problem && <Notice tone="bad" title={problem} />}
    </Dialog>
  );
}
