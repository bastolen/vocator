import { TrashIcon, DotsThreeIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Code as CodeBlock,
  Content,
  Dialog,
  IconButton,
  Menu,
  Notice,
  Page,
  Section,
  TextLink,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { sure } from '../sure.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { nameOf, type MailData, type Service } from './mail-data.ts';
import { Mailbox } from './mail-mailbox.tsx';
import { Overview } from './mail-overview.tsx';
import { ServiceForm } from './mail-service-form.tsx';
import { mailWords } from './mail-words.ts';

const help = 'https://docs.vocator.app/use/connect-mail-service/';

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

/** How Vocator hears what happened to emails. */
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
  const isOpen = address?.startsWith('https:');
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
        {reports?.isSilent && (
          <Notice tone="wait" stacked title={text.reportsSilent}>
            <p>{text.reportsSilentText}</p>
            <ul className="my-2 flex list-disc flex-col gap-1 ps-5">
              {text.reportsCauses.map((cause) => (
                <li key={cause}>{cause}</li>
              ))}
            </ul>
            <TextLink to={`${help}#nothing-comes-in`}>{text.reportsSilentHow}</TextLink>
          </Notice>
        )}
        {address && (
          <>
            {!isOpen && <Notice tone="wait">{text.reportsNeedHttps}</Notice>}
            {problem && <Notice tone="bad" title={problem} />}
            {isOpen &&
              (reports.canTurnOn ? (
                <div>
                  <Button
                    kind={reports.turnedOnAt ? 'second' : undefined}
                    busy={busy}
                    onClick={() => void turnOn()}
                  >
                    {reports.turnedOnAt ? text.reportsTurnOnAgain : text.reportsTurnOn}
                  </Button>
                  <p className="mt-2 text-small text-text-muted">
                    {reports.turnedOnAt ? text.reportsAgainText : text.reportsTurnOnText}
                  </p>
                </div>
              ) : (
                steps && (
                  <div>
                    <p>{text.reportsSteps}</p>
                    <ol className="mt-3 flex list-decimal flex-col gap-2 ps-5">
                      {steps.map((step) => (
                        <li key={step}>{step}</li>
                      ))}
                    </ol>
                  </div>
                )
              ))}
            <div>
              <p className="mb-2 font-semibold">{text.reportsAddress}</p>
              <CodeBlock>{address}</CodeBlock>
              <p className="mt-2 text-small text-text-muted">{text.reportsSecret}</p>
            </div>
          </>
        )}
        {reports && (
          <p className="text-small text-text-muted">
            {text.reportsOpens} <TextLink to={help}>{text.reportsHow}</TextLink>
          </p>
        )}
      </Section>
    </div>
  );
}
