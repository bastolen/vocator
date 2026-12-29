import { EnvelopeSimpleIcon } from '@phosphor-icons/react';

import { api, useApi } from '@vocator/plugin-kit/screen';
import { Button, Content, Notice, toast, useLanguage, useWords } from '@vocator/ui-kit';

import { isolate, type MailData, type Sender, type Service } from '../settings/mail-data.ts';
import { Overview } from '../settings/mail-overview.tsx';
import { ServiceForm } from '../settings/mail-service-form.tsx';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { SetupButtons, setupForm, SetupLayout, SkipButton } from './layout.tsx';

/** The first mail service and sender. Once there is one, this only shows it. */
export function EmailStep({ onDone }: { onDone: () => void }) {
  const text = useWords(words);
  const mail = useApi<MailData>('/mail');
  return (
    <SetupLayout title={text.setupStep.email} intro={text.setupEmailText}>
      <div className={setupForm}>
        <Content {...mail} kind="form">
          {(data) => {
            const { senders, services, defaults } = data;
            const sender = senders.find(({ id }) => id === defaults.service);
            const service = services.find(({ id, saved }) => saved && id === sender?.service);
            return sender && service ? (
              <Ready {...{ data, sender, service, onDone }} />
            ) : (
              <ServiceForm
                data={data}
                setupButtons={<SkipButton />}
                onSaved={(id) => {
                  if (!id) {
                    return mail.reload();
                  }
                  toast({ title: text.saved, detail: text.testSent(isolate(data.to)) });
                  onDone();
                }}
              />
            );
          }}
        </Content>
      </div>
    </SetupLayout>
  );
}

function Ready({
  data,
  sender,
  service,
  onDone,
}: {
  data: MailData;
  sender: Sender;
  service: Service;
  onDone: () => void;
}) {
  const text = useWords(words);
  const { locale } = useLanguage();
  const { busy, run, problem } = useTask();
  const names = [...(service.inEnv ? service.env : []), ...(sender.inEnv ? ['MAIL_FROM'] : [])];
  const test = async () => {
    const { to } = await api<{ to: string }>(`/mail/senders/${sender.id}/test`, { json: {} });
    toast({ title: text.testSent(isolate(to)) });
  };
  return (
    <div className="flex flex-col gap-6">
      {names.length > 0 && (
        <Notice title={text.setOnServer}>
          {text.fromEnv(new Intl.ListFormat(locale).format(names))}
        </Notice>
      )}
      <Overview service={service} data={data} sender={sender} />
      {names.length < 2 && <p className="text-small text-text-muted">{text.setupEmailLater}</p>}
      {problem && <Notice tone="bad" title={problem} />}
      <SetupButtons>
        <Button size="large" onClick={onDone}>
          {text.continue}
        </Button>
        <Button
          size="large"
          kind="second"
          icon={EnvelopeSimpleIcon}
          busy={busy}
          onClick={() => run(test)}
        >
          {text.sendTest}
        </Button>
      </SetupButtons>
    </div>
  );
}
