import { useState, type ComponentProps, type ReactNode } from 'react';

import { api } from '@vocator/plugin-kit/screen';
import {
  Button,
  Field,
  Form,
  PasswordField,
  Radios,
  Section,
  Segmented,
  Stack,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { sure } from '../sure.ts';
import { words } from '../words.ts';
import type { Kind, MailData, Security, Server, Service, Titles } from './mail-data.ts';
import { SenderFields, technical, TestedEnd, useTested } from './mail-parts.tsx';
import { mailWords } from './mail-words.ts';

/** The usual port for each. */
const smtpPorts = { tls: 465, starttls: 587 };
type Ports = typeof smtpPorts;
export const securityNames = { tls: 'TLS', starttls: 'STARTTLS' };

const isLocal = (host: string) =>
  ['localhost', '::1', '[::1]'].includes(host) || /^127\.\d+\.\d+\.\d+$/.test(host);

const emptyServer = { host: '', port: '', security: 'tls' as Security, user: '', password: '' };
type TypedServer = typeof emptyServer;

export const portNumber = ({ port, security }: TypedServer, ports: Ports) =>
  port ? Number(port) : ports[security];

export function serverOf(saved?: Server, ports = smtpPorts): TypedServer {
  if (!saved) {
    return emptyServer;
  }
  const { host, port, security, user } = saved;
  // Only when it is an unusual one, so another choice for the security also changes it.
  return { host, port: port === ports[security] ? '' : String(port), security, user, password: '' };
}

/** Sets up a mail service. A new one gets its first sender here too. */
export function ServiceForm({
  data,
  service,
  setupButtons,
  onSaved,
}: {
  data: MailData;
  /** Without it, this is for a new one. */
  service?: Service;
  /** In the setup, which has less to fill in: what comes next to the button. */
  setupButtons?: ReactNode;
  /** After a new one, with its id. */
  onSaved: (id?: string) => void;
}) {
  const text = useWords(words);
  const own = useWords(mailWords);
  const { language } = useLanguage();
  const { kinds, senders, to } = data;
  const [kindId, setKindId] = useState(service?.kind ?? sure(kinds[0]).id);
  const [name, setName] = useState(service?.name ?? '');
  const kind = sure(kinds.find(({ id }) => id === kindId));
  const savedServer = service && !kind.fields ? (service.saved as Server | undefined) : undefined;
  const savedTexts = service && kind.fields ? (service.saved as Titles | undefined) : undefined;
  const [server, setServer] = useState(() => serverOf(savedServer));
  const [way, setWay] = useState<'fields' | 'url'>('fields');
  const [url, setUrl] = useState('');
  /** What someone typed for each kind, so nothing is lost when they look at another one. */
  const [typed, setTyped] = useState<Record<string, Titles>>({});
  const [sender, setSender] = useState({ name: '', address: '' });
  const task = useTested(() => onSaved());
  const { error, problem, clear, save } = task;

  // The one in .env can still be without a service, and then it is the first to use this one.
  const envSender = senders.find(({ inEnv, service }) => inEnv && !service);
  const texts = { ...savedTexts, ...typed[kind.id] };
  const smtp = way === 'url' ? { url } : { ...server, port: portNumber(server, smtpPorts) };
  const isChanged =
    !service ||
    !service.saved ||
    name.trim() !== service.name ||
    (kind.fields
      ? Object.entries(typed[kind.id] ?? {}).some(
          ([key, text]) => text !== (savedTexts?.[key] ?? ''),
        )
      : way === 'url' || JSON.stringify(server) !== JSON.stringify(serverOf(savedServer)));
  const kindTitle = kind.titles?.[language] ?? kind.title;
  const isUsed = !service || senders.some((sender) => sender.service === service.id);

  const send = async () => {
    const reason = { text: text.reasonMail, action: text.save };
    const json = { name: name.trim(), typed: kind.fields ? texts : smtp };
    if (service) {
      return api<{ to?: string }>(`/mail/services/${service.id}`, {
        ...{ method: 'PUT', json: { ...json, version: service.version }, reason },
      });
    }
    const answer = await api<{ id: string; to: string }>('/mail/services', {
      ...{ method: 'POST', reason },
      json: { ...json, kind: kind.id, ...(!envSender && { sender }) },
    });
    onSaved(answer.id);
    return answer;
  };

  /** Puts a mistake at the field that it is about. */
  const at = (code: string) => (error?.code === code ? problem : undefined);
  /** The same for a field of a kind, which is behind the code. */
  const [mistake, field] = error?.code?.split(':') ?? [];
  const atField =
    Boolean(field) || ['smtp-url', 'smtp-host', 'password-needed', 'bad-sender'].some(at);

  return (
    <Form
      className="max-w-none gap-8!"
      onSubmit={(event) => {
        event.preventDefault();
        void save(isChanged, send);
      }}
    >
      {!service && (
        <Radios
          label={text.mailService}
          value={kind.id}
          onChange={(id) => {
            setKindId(id);
            clear();
          }}
          options={kinds.map(({ id, title, titles, description, descriptions }) => ({
            value: id,
            label: titles?.[language] ?? title,
            detail: descriptions?.[language] ?? description,
          }))}
        />
      )}

      <div className={service ? 'w-full' : 'w-full border-t border-line pt-7'}>
        <Part
          // The page already has this title when the service has no name of its own.
          isTitled={!service || Boolean(service.name)}
          title={kind.fields ? kindTitle : text.mailServer}
          intro={kind.fields ? undefined : text.mailServerText}
        >
          {kind.fields ? (
            <KindFields
              key={kind.id}
              fields={kind.fields}
              saved={savedTexts}
              texts={texts}
              mistake={(key) => (field === key ? text.errors[sure(mistake)] : undefined)}
              onChange={(change) => {
                setTyped((all) => ({ ...all, [kind.id]: { ...all[kind.id], ...change } }));
                clear();
              }}
            />
          ) : (
            <>
              <Segmented
                label={text.mailFillIn}
                value={way}
                onChange={(way) => {
                  setWay(way);
                  clear();
                }}
                options={[
                  { value: 'fields', label: text.mailFields },
                  { value: 'url', label: text.smtpUrl },
                ]}
              />
              {way === 'url' ? (
                <Field
                  {...technical}
                  label={text.smtpUrl}
                  hint={<bdi>{text.smtpUrlHint}</bdi>}
                  required
                  value={url}
                  error={at('smtp-url') ?? at('password-needed')}
                  onChange={(event) => {
                    setUrl(event.target.value);
                    clear();
                  }}
                />
              ) : (
                <ServerFields
                  server={server}
                  saved={savedServer}
                  at={(code) => at(code === 'host' ? 'smtp-host' : code)}
                  onChange={(change) => {
                    setServer((before) => ({ ...before, ...change }));
                    clear();
                  }}
                />
              )}
            </>
          )}
          {!setupButtons && (
            <Field
              label={own.name}
              hint={own.nameHint}
              height={44}
              autoComplete="off"
              maxLength={100}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                clear();
              }}
            />
          )}
        </Part>
      </div>

      {!service && (
        <div className="w-full border-t border-line pt-7">
          <Section title={own.firstSender} intro={own.firstSenderText}>
            {envSender ? (
              <Field
                label={text.sender}
                hint={text.fromEnv('MAIL_FROM')}
                dir="auto"
                height={44}
                readOnly
                value={
                  envSender.name ? `${envSender.name} <${envSender.address}>` : envSender.address
                }
              />
            ) : (
              <SenderFields
                {...sender}
                problem={at('bad-sender')}
                onChange={(change) => {
                  setSender((before) => ({ ...before, ...change }));
                  clear();
                }}
              />
            )}
          </Section>
        </div>
      )}

      <TestedEnd
        task={task}
        shownAtField={atField}
        to={to}
        hint={isUsed ? undefined : own.testWithoutSender}
        inSetup={Boolean(setupButtons)}
      >
        {setupButtons}
        {service?.saved && isChanged && (
          <Button
            type="button"
            kind="second"
            disabled={task.busy}
            onClick={() => {
              setName(service.name);
              setServer(serverOf(savedServer));
              setTyped({});
              setWay('fields');
              clear();
            }}
          >
            {text.backToSaved}
          </Button>
        )}
      </TestedEnd>
    </Form>
  );
}

function Part({ isTitled, ...part }: { isTitled: boolean } & ComponentProps<typeof Section>) {
  return isTitled ? <Section {...part} /> : <Stack>{part.children}</Stack>;
}

/** The fields of a service such as Mailjet. */
function KindFields({
  fields,
  saved,
  texts,
  mistake,
  onChange,
}: {
  fields: NonNullable<Kind['fields']>;
  saved?: Titles;
  texts: Titles;
  mistake: (key: string) => string | undefined;
  onChange: (change: Titles) => void;
}) {
  const text = useWords(words);
  const { language } = useLanguage();
  const keepsSecrets =
    saved && fields.every(({ key, secret }) => secret || texts[key] === saved[key]);
  return fields.map(({ key, title, titles, hint, hints, secret }) => {
    const FieldOf = secret ? PasswordField : Field;
    return (
      <FieldOf
        key={key}
        {...technical}
        autoComplete={secret ? 'new-password' : 'off'}
        label={titles?.[language] ?? title}
        hint={secret && keepsSecrets ? text.keepSecret : (hints?.[language] ?? hint)}
        maxLength={1000}
        required={!(secret && keepsSecrets)}
        value={texts[key] ?? ''}
        error={mistake(key)}
        onChange={(event) => onChange({ [key]: event.target.value.trim() })}
      />
    );
  });
}

/** The fields of a mail server, to send with or to read a mailbox. */
export function ServerFields({
  server,
  saved,
  ports = smtpPorts,
  texts,
  needsLogin,
  at,
  onChange,
}: {
  server: TypedServer;
  saved?: Server;
  ports?: Ports;
  /** In the place of the ones for sending. */
  texts?: { server: string; user: string } & Record<Security, string>;
  needsLogin?: boolean;
  /** The mistake with this code, or `host` for the server. */
  at: (code: string) => string | undefined;
  onChange: (change: Partial<TypedServer>) => void;
}) {
  const text = useWords(words);
  const { host, port, security, user, password } = server;
  const keepsPassword =
    saved?.hasPassword &&
    saved.host === host &&
    saved.port === portNumber(server, ports) &&
    saved.security === security &&
    saved.user === user;
  return (
    <>
      <Field
        {...technical}
        label={text.server}
        hint={isLocal(host) ? text.serverOwn : (texts?.server ?? text.serverHint)}
        maxLength={253}
        required
        value={host}
        error={at('host')}
        onChange={(event) => onChange({ host: event.target.value.trim() })}
      />
      <Radios
        label={text.security}
        value={security}
        onChange={(security) => onChange({ security })}
        options={[
          { value: 'tls', label: securityNames.tls, detail: texts?.tls ?? text.tlsText },
          {
            ...{ value: 'starttls', label: securityNames.starttls },
            detail: texts?.starttls ?? text.startTlsText,
          },
        ]}
      />
      <Field
        {...technical}
        label={text.port}
        hint={text.portHint(ports[security])}
        className="max-w-32"
        type="number"
        min={1}
        max={65535}
        value={port}
        onChange={(event) => onChange({ port: event.target.value })}
      />
      <Field
        {...technical}
        label={text.username}
        hint={texts?.user ?? text.usernameHint}
        maxLength={500}
        required={needsLogin}
        error={at('mailbox-user')}
        value={user}
        onChange={(event) => onChange({ user: event.target.value.trim() })}
      />
      {(user || needsLogin) && (
        <PasswordField
          {...technical}
          // So a browser does not fill in the password for Vocator itself.
          autoComplete="new-password"
          label={text.password}
          hint={keepsPassword && text.keepPassword}
          maxLength={1000}
          required={!keepsPassword}
          value={password}
          error={at('password-needed')}
          onChange={(event) => onChange({ password: event.target.value })}
        />
      )}
    </>
  );
}
