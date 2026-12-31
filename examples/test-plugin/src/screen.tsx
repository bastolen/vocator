import { useState } from 'react';

import { api, ApiError, Link, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  Empty,
  Field,
  Form,
  List,
  ListItem,
  Page,
  Section,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import './screen.css';
import { Things } from './things-screen.tsx';
import { words } from './words.ts';

export { campaignSteps } from './campaign-looks.tsx';
export { emailBlocks } from './block-looks.tsx';
export { formQuestions } from './colors-look.tsx';
export { parts } from './parts.tsx';
export { fieldTypes } from './percent.tsx';
export { setupSteps } from './setup-step.tsx';

const base = '/plugins/test-plugin';

/** Has a screen for every item in the menu, by the end of the address. */
export default function TestScreen() {
  const path = location.pathname.split(`${base}/`)[1] ?? '';
  switch (path) {
    case 'log':
      return <Log />;
    case 'mail':
      return <Mail />;
    case 'things':
      return <Things />;
    default:
      return <Start />;
  }
}

function Start() {
  const text = useWords(words);
  const user = useUser();
  const me = useApi<{ name: string }>(`${base}/me`);
  return (
    <Page title={text.title} intro={text.intro}>
      <Content {...me}>{({ name }) => <p>{text.signedIn(name)}</p>}</Content>
      {user.may('test-plugin.edit') && (
        <>
          <SavePerson />
          <CallSystem />
        </>
      )}
    </Page>
  );
}

interface Saved {
  status: 'added' | 'updated' | 'refused';
  id?: string;
  problem?: string;
}

function SavePerson() {
  const text = useWords(words);
  const [email, setEmail] = useState('');
  const [firstName, setFirstName] = useState('');
  const [saved, setSaved] = useState<Saved>();
  const save = async () =>
    setSaved(await api<Saved>(`${base}/people`, { json: { email, firstName } }));
  return (
    <Section title={text.save}>
      <Form action={save}>
        <Field
          type="email"
          label={text.email}
          value={email}
          onChange={({ target }) => setEmail(target.value)}
          required
        />
        <Field
          label={text.firstName}
          value={firstName}
          onChange={({ target }) => setFirstName(target.value)}
        />
        <Button>{text.save}</Button>
      </Form>
      <p role="status">
        {saved && [text.saved[saved.status], saved.problem].filter(Boolean).join(': ')}{' '}
        {saved?.id && <Link to={`/contacts/${saved.id}`}>{text.open}</Link>}
      </p>
    </Section>
  );
}

function CallSystem() {
  const text = useWords(words);
  const [address, setAddress] = useState('https://example.com');
  const [answer, setAnswer] = useState<{ status?: number; problem?: string }>();
  const call = async () => setAnswer(await api(`${base}/call`, { json: { address } }));
  return (
    <Section title={text.call}>
      <Form action={call}>
        <Field
          type="url"
          label={text.address}
          hint={text.callHint}
          value={address}
          onChange={({ target }) => setAddress(target.value)}
          required
        />
        <Button>{text.call}</Button>
      </Form>
      <p role="status">{answer && (answer.problem ?? text.answer(answer.status ?? 0))}</p>
    </Section>
  );
}

function useTime() {
  const { locale } = useLanguage();
  return (at: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'medium' }).format(
      new Date(at),
    );
}

function Log() {
  const text = useWords(words);
  const time = useTime();
  const lines = useApi<{ id: string; at: string; hook: string; detail: string | null }[]>(
    `${base}/log`,
  );
  async function empty() {
    await api(`${base}/log`, { method: 'DELETE' });
    lines.reload();
  }
  return (
    <Page
      title={text.log}
      actions={
        useUser().may('test-plugin.edit') && (
          <Button kind="second" onClick={empty}>
            {text.empty}
          </Button>
        )
      }
    >
      <Content {...lines} empty={<Empty title={text.noLog} />}>
        {(lines) => (
          <List>
            {lines.map(({ id, at, hook, detail }) => (
              <ListItem
                key={id}
                // eslint-disable-next-line better-tailwindcss/no-unknown-classes -- It is in screen.css.
                title={<span className="test-plugin-mark">{hook}</span>}
                detail={detail}
                after={time(at)}
              />
            ))}
          </List>
        )}
      </Content>
    </Page>
  );
}

const kinds = ['arrived', 'opened', 'bounced', 'spam', 'unsubscribed'] as const;

function Mail() {
  const text = useWords(words);
  const time = useTime();
  const emails = useApi<
    { id: string; at: string; recipient: string; subject: string; countsOpens: boolean }[]
  >(`${base}/emails`);

  async function remove(id: string) {
    await api(`${base}/emails/${id}`, { method: 'DELETE' });
    emails.reload();
    toast({ title: text.inBin });
  }

  /** Sends what a mail provider would tell Vocator about this email. */
  async function report(id: string, kind: (typeof kinds)[number]) {
    try {
      const { address, body, signature } = await api<{
        address: string | null;
        body: string;
        signature: string;
      }>(`${base}/emails/${id}/report`, { json: { kind } });
      if (!address) {
        toast({ kind: 'wait', title: text.noReports });
        return;
      }
      const headers = { 'X-Test-Plugin-Signature': signature };
      const { ok } = await fetch(new URL(address).pathname, { method: 'POST', body, headers });
      toast(ok ? { title: text.reported } : { kind: 'failed', title: text.failed });
    } catch (error) {
      const detail = error instanceof ApiError ? error.message : undefined;
      toast({ kind: 'failed', title: text.failed, detail });
    }
  }

  return (
    <Page title={text.mail} intro={text.mailIntro}>
      <Content {...emails} empty={<Empty title={text.noMail} />}>
        {(emails) => (
          <List>
            {emails.map(({ id, at, recipient, subject, countsOpens }) => (
              <ListItem
                key={id}
                title={subject}
                detail={`${recipient}, ${time(at)}`}
                after={
                  <>
                    {kinds
                      .filter((kind) => kind !== 'opened' || countsOpens)
                      .map((kind) => (
                        <Button
                          key={kind}
                          kind="quiet"
                          size="small"
                          aria-label={text.reportOf(text.report[kind], subject)}
                          onClick={() => report(id, kind)}
                        >
                          {text.report[kind]}
                        </Button>
                      ))}
                    <Button
                      kind="quiet"
                      size="small"
                      aria-label={text.reportOf(text.delete, subject)}
                      onClick={() => remove(id)}
                    >
                      {text.delete}
                    </Button>
                  </>
                }
              />
            ))}
          </List>
        )}
      </Content>
    </Page>
  );
}
