import { TrashIcon, DotsThreeIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Code as CodeBlock,
  Content,
  Details,
  Dialog,
  IconButton,
  Menu,
  Notice,
  Page,
  Section,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { sure } from '../sure.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { nameOf, type MailData, type Server, type Service, type Titles } from './mail-data.ts';
import { Mailbox } from './mail-mailbox.tsx';
import { Code } from './mail-parts.tsx';
import { securityNames, ServiceForm } from './mail-service-form.tsx';
import { mailWords } from './mail-words.ts';

export function NewServicePage({ reloadSession }: { reloadSession: () => void }) {
  const text = useWords(mailWords);
  const navigate = useNavigate();
  const mail = useApi<MailData>('/mail');
  return (
    <Page title={text.newService} back="/settings/email">
      <Content {...mail}>
        {(data) => (
          <div className="max-w-[560px]">
            <ServiceForm
              data={data}
              onSaved={(id) => {
                if (!id) {
                  return;
                }
                reloadSession();
                void navigate(`/settings/email/services/${id}`, { replace: true });
              }}
            />
          </div>
        )}
      </Content>
    </Page>
  );
}

/** One mail service: its settings, and how it tells what happened to emails. */
export function ServicePage({ reloadSession }: { reloadSession: () => void }) {
  const text = useWords(mailWords);
  const general = useWords(words);
  const { language, locale } = useLanguage();
  const { may } = useUser();
  const { id } = useParams();
  const [deletes, setDeletes] = useState(false);
  const mail = useApi<MailData>('/mail');
  const service = mail.data?.services.find((service) => service.id === id);
  const name = service && nameOf(service, sure(mail.data).kinds, language);

  return (
    <Page
      title={name ?? text.services}
      back="/settings/email"
      actions={
        service &&
        !service.inEnv &&
        may('mail.edit') && (
          <Menu
            align="end"
            trigger={(open) => (
              <IconButton {...open} icon={DotsThreeIcon} label={text.more(sure(name))} />
            )}
            items={[
              {
                ...{ label: text.deleteService, icon: TrashIcon, danger: true },
                onSelect: () => setDeletes(true),
              },
            ]}
          />
        )
      }
    >
      <Content {...mail}>
        {(data) =>
          service ? (
            <div className="flex max-w-[560px] flex-col gap-8">
              {service.inEnv && (
                <Notice>{general.fromEnv(new Intl.ListFormat(locale).format(service.env))}</Notice>
              )}
              {service.gone && (
                <Notice tone="bad" title={text.serviceGone}>
                  {text.serviceGoneText}
                </Notice>
              )}
              {service.broken && (
                <Notice tone="bad" title={text.serviceBroken}>
                  {text.serviceBrokenText}
                </Notice>
              )}
              {service.inEnv || service.gone || !may('mail.edit') ? (
                <Overview service={service} data={data} />
              ) : (
                <ServiceForm
                  // Not for a new version, or it could not say that the test email is sent.
                  key={service.id}
                  data={data}
                  service={service}
                  onSaved={() => {
                    mail.reload();
                    reloadSession();
                  }}
                />
              )}
              {service.mailbox && service.saved ? (
                <Mailbox service={service} mailbox={service.mailbox} reload={mail.reload} />
              ) : (
                <Reports service={service} reload={mail.reload} />
              )}
              {deletes && (
                <DeleteService
                  service={service}
                  name={sure(name)}
                  isUsed={data.senders.some((sender) => sender.service === service.id)}
                  onClose={() => setDeletes(false)}
                />
              )}
            </div>
          ) : (
            <Notice tone="wait">{text.notThere}</Notice>
          )
        }
      </Content>
    </Page>
  );
}

function DeleteService({
  service,
  name,
  isUsed,
  onClose,
}: {
  service: Service;
  name: string;
  isUsed: boolean;
  onClose: () => void;
}) {
  const text = useWords(mailWords);
  const general = useWords(words);
  const navigate = useNavigate();
  const { busy, run, problem } = useTask();

  async function remove() {
    const reason = { text: general.reasonMail, action: text.delete };
    const gone = await run(() => api(`/mail/services/${service.id}`, { method: 'DELETE', reason }));
    if (!gone) {
      return;
    }
    toast({ title: text.serviceDeleted });
    void navigate('/settings/email', { replace: true });
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={text.deleteServiceTitle(name)}
      intro={isUsed ? text.serviceUsed : text.deleteServiceText}
      tone="bad"
      actions={
        <>
          <Button kind="second" onClick={onClose}>
            {isUsed ? general.close : general.cancel}
          </Button>
          {!isUsed && (
            <Button kind="danger" busy={busy} onClick={() => void remove()}>
              {text.delete}
            </Button>
          )}
        </>
      }
    >
      {problem && <Notice tone="bad" title={problem} />}
    </Dialog>
  );
}

/** For who may only look, and for what is in .env. */
function Overview({ service, data }: { service: Service; data: MailData }) {
  const text = useWords(words);
  const { language } = useLanguage();
  const { saved } = service;
  const kind = data.kinds.find(({ id }) => id === service.kind);
  if (!saved || !kind) {
    return null;
  }
  return (
    <Details
      items={[
        { name: text.mailService, value: kind.titles?.[language] ?? kind.title },
        ...(kind.fields
          ? kind.fields.map(({ key, title, titles, secret }) => ({
              name: titles?.[language] ?? title,
              value: secret ? text.passwordSet : <Code>{(saved as Titles)[key] ?? ''}</Code>,
            }))
          : serverItems(saved as Server, text)),
      ]}
    />
  );
}

const serverItems = (server: Server, text: (typeof words)['en']) => {
  const { host, port, security, user, hasPassword, local } = server;
  return [
    { name: text.server, value: <Code>{host}</Code> },
    { name: text.port, value: <Code>{port}</Code> },
    {
      name: text.security,
      value: local ? text.serverLocal : <Code>{securityNames[security]}</Code>,
    },
    { name: text.username, value: user ? <Code>{user}</Code> : text.none },
    { name: text.password, value: hasPassword ? text.passwordSet : text.none },
  ];
};

/** How Vocator hears which emails came back. */
function Reports({ service, reload }: { service: Service; reload: () => void }) {
  const text = useWords(words);
  const { date, language } = useLanguage();
  const { busy, run, problem } = useTask();
  if (!service.saved) {
    return null;
  }
  const { reports } = service;
  const moment = (at: string) => date(at, { dateStyle: 'long', timeStyle: 'short' });
  const address = reports?.address;
  const steps = reports?.stepsIn?.[language] ?? reports?.steps;

  async function turnOn() {
    if (
      !(await run(() => api(`/mail/services/${service.id}/reports`, { method: 'POST', json: {} })))
    ) {
      return;
    }
    toast({ title: text.reportsDone });
    reload();
  }

  return (
    <div className="border-t border-line pt-7">
      <Section title={text.reports} intro={reports ? text.reportsText : text.reportsNone}>
        {reports && (
          <p>
            {reports.heardAt
              ? text.reportsHeard(moment(reports.heardAt))
              : reports.turnedOnAt
                ? text.reportsOn(moment(reports.turnedOnAt))
                : text.reportsNothing}
          </p>
        )}
        {address &&
          (address.startsWith('https:') ? (
            <>
              {problem && <Notice tone="bad" title={problem} />}
              {reports.canTurnOn ? (
                <div>
                  <Button
                    kind={reports.turnedOnAt ? 'second' : undefined}
                    busy={busy}
                    onClick={() => void turnOn()}
                  >
                    {reports.turnedOnAt ? text.reportsTurnOnAgain : text.reportsTurnOn}
                  </Button>
                  <p className="mt-2 text-small text-text-muted">{text.reportsTurnOnText}</p>
                </div>
              ) : (
                <div>
                  {steps && (
                    <>
                      <p>{text.reportsSteps}</p>
                      <ol className="my-3 flex list-decimal flex-col gap-2 ps-5">
                        {steps.map((step) => (
                          <li key={step}>{step}</li>
                        ))}
                      </ol>
                    </>
                  )}
                  <p className="mb-2 font-semibold">{text.reportsAddress}</p>
                  <CodeBlock>{address}</CodeBlock>
                  <p className="mt-2 text-small text-text-muted">{text.reportsSecret}</p>
                </div>
              )}
            </>
          ) : (
            <Notice tone="wait">{text.reportsNeedHttps}</Notice>
          ))}
      </Section>
    </div>
  );
}
