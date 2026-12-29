import { EnvelopeSimpleIcon, PaperPlaneTiltIcon, PlusIcon } from '@phosphor-icons/react';

import { useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  Empty,
  IconTile,
  List,
  ListItem,
  Notice,
  Section,
  Status,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { words } from '../words.ts';
import { nameOf, type MailData, type Sender } from './mail-data.ts';
import { ServiceForm } from './mail-service-form.tsx';
import { mailWords } from './mail-words.ts';
import { SettingsPage } from './settings-pages.tsx';

export function MailPage({ reloadSession }: { reloadSession: () => void }) {
  const text = useWords(words);
  const { may } = useUser();
  const mail = useApi<MailData>('/mail');
  return (
    <SettingsPage of="email" intro={text.mailIntro}>
      <Content {...mail}>
        {(data) => (
          <div className="flex max-w-[860px] flex-col gap-9">
            <State data={data} />
            {data.services.length === 0 && may('mail.edit') ? (
              <ServiceForm
                data={data}
                onSaved={() => {
                  mail.reload();
                  // Other screens only offer to send something when that is possible.
                  reloadSession();
                }}
              />
            ) : (
              <>
                <Senders data={data} />
                <Services data={data} />
              </>
            )}
          </div>
        )}
      </Content>
    </SettingsPage>
  );
}

/** Whether a sender has a service that works. */
const canSend = ({ service }: Sender, { services }: MailData) =>
  services.some(({ id, saved }) => id === service && saved);

/** What someone has to know before they look at the settings themselves. */
function State({ data }: { data: MailData }) {
  const text = useWords(words);
  const own = useWords(mailWords);
  const { senders, defaults } = data;
  // The emails of Vocator itself come from this one.
  const usual = senders.find(({ id }) => id === defaults.service);
  if (!usual || !canSend(usual, data)) {
    return (
      <Notice tone={senders.length ? 'bad' : 'wait'} title={text.noMail}>
        {senders.length && data.services.length ? own.someBrokenText : text.noMailText}
      </Notice>
    );
  }
  if (senders.every((sender) => canSend(sender, data))) {
    return null;
  }
  return (
    <Notice tone="bad" title={own.someBroken}>
      {own.someBrokenText}
    </Notice>
  );
}

function Senders({ data }: { data: MailData }) {
  const text = useWords(mailWords);
  const { language } = useLanguage();
  const { may } = useUser();
  const { senders, services, kinds, defaults } = data;

  const roleOf = (id: string) => {
    if (senders.length < 2) {
      return;
    }
    const [marketing, service] = [defaults.marketing === id, defaults.service === id];
    if (marketing && service) {
      return text.isDefault;
    }
    return marketing ? text.isMarketing : service ? text.isService : undefined;
  };

  return (
    <Section
      title={text.senders}
      intro={text.sendersText}
      actions={
        may('mail.edit') &&
        senders.length > 0 && (
          <Button kind="second" icon={PlusIcon} to="/settings/email/senders/new">
            {text.addSender}
          </Button>
        )
      }
    >
      {senders.length === 0 ? (
        <Empty
          icon={EnvelopeSimpleIcon}
          title={text.noSenders}
          action={
            may('mail.edit') && (
              <Button icon={PlusIcon} to="/settings/email/senders/new">
                {text.addSender}
              </Button>
            )
          }
        >
          {text.noSendersText}
        </Empty>
      ) : (
        <List>
          {senders.map((sender) => {
            const { id, name, address, inEnv, domain } = sender;
            const service = services.find(({ id }) => id === sender.service);
            const role = roleOf(id);
            return (
              <ListItem
                key={id}
                to={`/settings/email/senders/${id}`}
                before={<IconTile icon={EnvelopeSimpleIcon} />}
                title={name || address}
                detail={
                  <>
                    <span className="block wrap-anywhere">
                      {name && (
                        <>
                          <bdi>{address}</bdi>,{' '}
                        </>
                      )}
                      {service ? text.through(nameOf(service, kinds, language)) : text.noService}
                    </span>
                    {(role || inEnv) && (
                      <span className="block">
                        {[role, inEnv && text.inEnv].filter(Boolean).join(', ')}
                      </span>
                    )}
                  </>
                }
                after={
                  !canSend(sender, data) ? (
                    <Status tone="bad">{text.broken}</Status>
                  ) : (
                    domain === 'wrong' && <Status tone="wait">{text.domainWrong}</Status>
                  )
                }
              />
            );
          })}
        </List>
      )}
    </Section>
  );
}

function Services({ data }: { data: MailData }) {
  const text = useWords(mailWords);
  const { language } = useLanguage();
  const { may } = useUser();
  const { senders, services, kinds } = data;
  if (!services.length) {
    return null;
  }
  return (
    <Section
      title={text.services}
      intro={text.servicesText}
      actions={
        may('mail.edit') && (
          <Button kind="second" icon={PlusIcon} to="/settings/email/services/new">
            {text.addService}
          </Button>
        )
      }
    >
      <List>
        {services.map((service) => {
          const count = senders.filter((sender) => sender.service === service.id).length;
          return (
            <ListItem
              key={service.id}
              to={`/settings/email/services/${service.id}`}
              before={<IconTile icon={PaperPlaneTiltIcon} />}
              title={nameOf(service, kinds, language)}
              detail={[count ? text.senderCount(count) : text.notUsed, service.inEnv && text.inEnv]
                .filter(Boolean)
                .join(', ')}
              after={!service.saved && <Status tone="bad">{text.broken}</Status>}
            />
          );
        })}
      </List>
    </Section>
  );
}
