import { DotsThreeIcon, TrashIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  Details,
  Dialog,
  Form,
  IconButton,
  Menu,
  Notice,
  Page,
  SelectField,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { sure } from '../sure.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { DomainCheck } from './domain-check.tsx';
import { nameOf, type MailData, type Sender } from './mail-data.ts';
import { Code, SenderFields, TestedEnd, useTested } from './mail-parts.tsx';
import { mailWords } from './mail-words.ts';

export function NewSenderPage({ reloadSession }: { reloadSession: () => void }) {
  const text = useWords(mailWords);
  const navigate = useNavigate();
  const mail = useApi<MailData>('/mail');
  return (
    <Page title={text.newSender} back="/settings/email">
      <Content {...mail}>
        {(data) => (
          <div className="max-w-[560px]">
            <SenderForm
              data={data}
              onSaved={(id) => {
                if (!id) {
                  return;
                }
                reloadSession();
                void navigate(`/settings/email/senders/${id}`, { replace: true });
              }}
            />
          </div>
        )}
      </Content>
    </Page>
  );
}

/** One sender: who it is, its mail service, and whether inboxes trust its domain. */
export function SenderPage({ reloadSession }: { reloadSession: () => void }) {
  const text = useWords(mailWords);
  const general = useWords(words);
  const { language } = useLanguage();
  const { may } = useUser();
  const { id } = useParams();
  const [deletes, setDeletes] = useState(false);
  const mail = useApi<MailData>('/mail');
  const sender = mail.data?.senders.find((sender) => sender.id === id);
  const name = sender && (sender.name || sender.address);

  return (
    <Page
      title={name ?? text.senders}
      back="/settings/email"
      actions={
        sender &&
        !sender.inEnv &&
        may('mail.edit') && (
          <Menu
            align="end"
            trigger={(open) => (
              <IconButton {...open} icon={DotsThreeIcon} label={text.more(sure(name))} />
            )}
            items={[
              {
                ...{ label: text.deleteSender, icon: TrashIcon, danger: true },
                onSelect: () => setDeletes(true),
              },
            ]}
          />
        )
      }
    >
      <Content {...mail}>
        {(data) => {
          if (!sender) {
            return <Notice tone="wait">{text.notThere}</Notice>;
          }
          const service = data.services.find(({ id }) => id === sender.service);
          const mayChange = may('mail.edit') && (!sender.inEnv || data.canMoveEnvSender);
          return (
            <div className="flex max-w-[560px] flex-col gap-8">
              {sender.inEnv && <Notice>{general.fromEnv('MAIL_FROM')}</Notice>}
              {(sender.inEnv || !mayChange) && (
                <Details
                  items={[
                    ...(sender.name ? [{ name: general.name, value: sender.name }] : []),
                    { name: general.senderAddress, value: <Code>{sender.address}</Code> },
                    ...(mayChange
                      ? []
                      : [
                          {
                            name: text.service,
                            value: service ? nameOf(service, data.kinds, language) : text.noService,
                          },
                        ]),
                  ]}
                />
              )}
              {mayChange && (
                <SenderForm
                  key={sender.id}
                  data={data}
                  sender={sender}
                  onSaved={() => {
                    mail.reload();
                    reloadSession();
                  }}
                />
              )}
              <DomainCheck
                key={`${sender.address} ${sender.service} ${service?.version}`}
                sender={sender.id}
              />
              {deletes && (
                <DeleteSender
                  sender={sender}
                  name={sure(name)}
                  isDefault={[data.defaults.marketing, data.defaults.service].includes(sender.id)}
                  onClose={() => setDeletes(false)}
                />
              )}
            </div>
          );
        }}
      </Content>
    </Page>
  );
}

/** The form for a sender: the name, the address and the mail service. */
function SenderForm({
  data,
  sender,
  onSaved,
}: {
  data: MailData;
  /** Without it, this is for a new one. */
  sender?: Sender;
  /** After a new one, with its id. */
  onSaved: (id?: string) => void;
}) {
  const text = useWords(mailWords);
  const general = useWords(words);
  const { language } = useLanguage();
  const { services, kinds, to } = data;
  const working = services.filter(({ saved }) => saved);
  const [typed, setTyped] = useState({ name: sender?.name ?? '', address: sender?.address ?? '' });
  const [service, setService] = useState(sender?.service ?? working[0]?.id ?? '');
  const task = useTested(() => onSaved());
  const { error, problem, clear, save } = task;
  const isChanged =
    !sender ||
    typed.name.trim() !== sender.name ||
    typed.address !== sender.address ||
    service !== sender.service;
  const badSender = error?.code === 'bad-sender' ? problem : undefined;

  const send = async () => {
    const reason = { text: general.reasonMail, action: general.save };
    const json = { ...(!sender?.inEnv && typed), service };
    if (sender) {
      return api<{ to?: string }>(`/mail/senders/${sender.id}`, {
        ...{ method: 'PUT', json: { ...json, version: sender.version }, reason },
      });
    }
    const answer = await api<{ id: string; to: string }>('/mail/senders', {
      ...{ method: 'POST', json, reason },
    });
    onSaved(answer.id);
    return answer;
  };

  return (
    <Form
      className="max-w-none"
      onSubmit={(event) => {
        event.preventDefault();
        void save(isChanged, send);
      }}
    >
      {!sender?.inEnv && (
        <SenderFields
          {...typed}
          problem={badSender}
          onChange={(change) => {
            setTyped((before) => ({ ...before, ...change }));
            clear();
          }}
        />
      )}
      <SelectField
        label={text.service}
        hint={text.senderText}
        value={service}
        onChange={(service) => {
          setService(service);
          clear();
        }}
        // Also the one that it has now, when that does not work.
        options={services
          .filter(({ id, saved }) => saved || id === sender?.service)
          .map((service) => ({ value: service.id, label: nameOf(service, kinds, language) }))}
      />
      <TestedEnd task={task} shownAtField={Boolean(badSender)} to={to} />
    </Form>
  );
}

function DeleteSender({
  sender,
  name,
  isDefault,
  onClose,
}: {
  sender: Sender;
  name: string;
  isDefault: boolean;
  onClose: () => void;
}) {
  const text = useWords(mailWords);
  const general = useWords(words);
  const navigate = useNavigate();
  const { busy, run, problem } = useTask();

  async function remove() {
    const reason = { text: general.reasonMail, action: text.delete };
    const gone = await run(() => api(`/mail/senders/${sender.id}`, { method: 'DELETE', reason }));
    if (!gone) {
      return;
    }
    toast({ title: text.senderDeleted });
    void navigate('/settings/email', { replace: true });
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={text.deleteSenderTitle(name)}
      intro={
        isDefault
          ? text.isDefaultText
          : sender.emails
            ? text.deleteSenderUsed(sender.emails)
            : text.deleteSenderText
      }
      tone="bad"
      actions={
        <>
          <Button kind="second" onClick={onClose}>
            {isDefault ? general.close : general.cancel}
          </Button>
          {!isDefault && (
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
