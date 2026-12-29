import { useState, type FormEvent } from 'react';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import type { DnsRecord, DomainPart } from '@vocator/plugin-kit/server';
import {
  Button,
  Code,
  Content,
  Field,
  Form,
  Notice,
  Section,
  Status,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import type { DomainPartName } from '../../../server/src/domain-check.ts';
import { sure } from '../sure.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { domainWords } from './domain-words.ts';

interface Part extends DomainPart {
  part: DomainPartName;
  /** Goes back with a dismissal, so that is about this result. */
  seen: string;
  dismissed: boolean;
}

interface Check {
  domain: string;
  checkedAt: string;
  parts: Part[];
  /** Only for a service that does not say it itself. */
  dkimName: { name: string; inEnv: boolean } | null;
}

const tones = { good: 'good', advice: 'good', wrong: 'bad', unknown: 'quiet' } as const;

/** Whether inboxes can trust emails from the domain of a sender. */
export function DomainCheck({ sender }: { sender: string }) {
  const text = useWords(domainWords);
  const { date } = useLanguage();
  const found = useApi<{ check: Check | null }>(`/mail/domain?sender=${sender}`);
  const { busy, run, problem } = useTask();

  async function again() {
    if (await run(() => api('/mail/domain', { method: 'POST', json: { sender } }))) {
      found.reload();
    }
  }

  return (
    <Content {...found}>
      {({ check }) =>
        check && (
          <div className="border-t border-line pt-7">
            <Section title={text.title} intro={text.intro(`\u2066${check.domain}\u2069`)}>
              {problem && <Notice tone="bad" title={problem} />}
              <ul className="flex flex-col divide-y divide-line border-y border-line">
                {check.parts.map((part) => (
                  <li key={part.part} className="py-4">
                    <PartOf {...{ sender, part }} dkimName={check.dkimName} reload={found.reload} />
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap items-center gap-3">
                <Button kind="second" busy={busy} onClick={() => void again()}>
                  {text.again}
                </Button>
                <span role="status" className="text-small text-text-muted">
                  {text.checkedAt(date(check.checkedAt, { dateStyle: 'long', timeStyle: 'short' }))}
                </span>
              </div>
            </Section>
          </div>
        )
      }
    </Content>
  );
}

/** One part of the check of a domain, such as SPF, with the records that someone has to add. */
function PartOf({
  sender,
  part,
  dkimName,
  reload,
}: {
  sender: string;
  part: Part;
  dkimName: Check['dkimName'];
  reload: () => void;
}) {
  const text = useWords(domainWords);
  const { may } = useUser();
  const { busy, run, problem } = useTask();
  const { part: id, state, why, records, name, found, seen, dismissed } = part;
  const label = id.toUpperCase();
  const isPending = why === 'pending';
  const canDismiss = (state === 'wrong' || state === 'advice') && may('mail.edit');
  const explained =
    id === 'spf' && state === 'good' && !why && dkimName
      ? text.spfGood
      : why && (text.whyIn[id][why] ?? text.why[why]);

  async function dismiss(dismissed: boolean) {
    const json = { sender, part: id, seen, dismissed };
    await run(() => api('/mail/domain/dismissed', { method: 'PUT', json }));
    // Also when someone else was first, to show what it is now.
    reload();
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <h3 className="font-semibold">{label}</h3>
          <p className="text-small text-text-muted">{text.what[id]}</p>
        </div>
        <Status tone={dismissed ? 'quiet' : isPending ? 'wait' : tones[state]}>
          {text.states[isPending ? 'pending' : state]}
        </Status>
      </div>
      {problem && <Notice tone="bad" title={problem} />}
      {dismissed ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="text-small text-text-muted">{text.dismissed}</p>
          {canDismiss && (
            <Button
              kind="quiet"
              busy={busy}
              aria-label={text.backPart(label)}
              onClick={() => void dismiss(false)}
            >
              {text.back}
            </Button>
          )}
        </div>
      ) : (
        <>
          {explained && <p>{explained}</p>}
          {records && records.length > 0 && (
            <Records
              records={records}
              isNew={records.length > 1 || sure(records[0]).name !== name}
              isStrict={id === 'dmarc'}
            />
          )}
          {found && (
            <details>
              <summary className="cursor-pointer text-small text-link">{text.found}</summary>
              <div className="mt-2 flex flex-col gap-2">
                {name && <bdi className="text-small break-all text-text-muted">{name}</bdi>}
                <Code>{found}</Code>
              </div>
            </details>
          )}
          {id === 'dkim' && dkimName && <DkimName {...{ sender, reload }} saved={dkimName} />}
          {canDismiss && (
            <div>
              <Button
                kind="second"
                busy={busy}
                aria-label={text.dismissPart(label)}
                onClick={() => void dismiss(true)}
              >
                {text.dismiss}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** What to add to the DNS. Each name and value is one to copy. */
function Records({
  records,
  isNew,
  isStrict,
}: {
  records: DnsRecord[];
  isNew: boolean;
  isStrict: boolean;
}) {
  const text = useWords(domainWords);
  return (
    <>
      <p>{isNew ? (records.length > 1 ? text.addSeveral : text.add) : text.replace}</p>
      {records.map(({ type, name, value }) => (
        <dl
          key={`${type} ${name}`}
          className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-2"
        >
          <dt className="text-small text-text-muted">{text.type}</dt>
          <dd className="font-mono text-small">{type}</dd>
          <dt className="text-small text-text-muted">{text.name}</dt>
          <dd>
            <Code>{name}</Code>
          </dd>
          <dt className="text-small text-text-muted">{text.value}</dt>
          <dd>
            <Code>{value}</Code>
          </dd>
        </dl>
      ))}
      {isStrict && <Notice tone="wait">{text.strict}</Notice>}
    </>
  );
}

/** Only a mail server knows what its DKIM record is called. */
function DkimName({
  sender,
  saved,
  reload,
}: {
  sender: string;
  saved: NonNullable<Check['dkimName']>;
  reload: () => void;
}) {
  const text = useWords(domainWords);
  const general = useWords(words);
  const { may } = useUser();
  const { name, inEnv } = saved;
  const [typed, setTyped] = useState(name);
  const { busy, run, error, problem, clear } = useTask();
  if (inEnv) {
    return <Notice>{general.fromEnv('MAIL_DKIM_RECORD')}</Notice>;
  }
  if (!may('mail.edit')) {
    return null;
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const json = { sender, name: typed, was: name };
    if (await run(() => api('/mail/domain/dkim', { method: 'PUT', json }))) {
      reload();
    }
  }

  const isWrong = error?.code === 'bad-dkim-name';
  return (
    <Form onSubmit={save}>
      {problem && !isWrong && <Notice tone="bad" title={problem} />}
      <Field
        label={text.dkimName}
        hint={text.dkimHint}
        error={isWrong ? problem : undefined}
        dir="ltr"
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        maxLength={255}
        value={typed}
        onChange={({ target }) => {
          clear();
          setTyped(target.value);
        }}
      />
      <Button kind="second" busy={busy} disabled={typed.trim() === name}>
        {general.save}
      </Button>
    </Form>
  );
}
