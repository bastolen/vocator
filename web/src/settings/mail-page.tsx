import { EnvelopeSimpleIcon, PaperPlaneTiltIcon, PlusIcon } from '@phosphor-icons/react';
import { useState, type FormEvent } from 'react';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Checkbox,
  Content,
  Details,
  Empty,
  Field,
  Form,
  IconTile,
  List,
  ListItem,
  Notice,
  Page,
  Radios,
  Section,
  SelectField,
  Status,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { nameOf, type MailData, type Sender } from './mail-data.ts';
import { ServiceForm } from './mail-service-form.tsx';
import { mailWords } from './mail-words.ts';

export function MailPage({ reloadSession }: { reloadSession: () => void }) {
  const text = useWords(words);
  const { may } = useUser();
  const mail = useApi<MailData>('/mail');
  return (
    <Page title={text.mail} intro={text.mailIntro}>
      <Content {...mail}>
        {(data) => (
          <div className="flex max-w-[560px] flex-col gap-8">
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
                {data.senders.length > 1 && (
                  <Defaults key={data.defaults.version} data={data} reload={mail.reload} />
                )}
                <Services data={data} />
              </>
            )}
            <Pace key={data.pace.version} pace={data.pace} reload={mail.reload} />
            <Limit key={`limit ${data.limit.version}`} limit={data.limit} reload={mail.reload} />
            <Following
              key={Object.values(data.following.versions).join()}
              following={data.following}
              reload={mail.reload}
            />
          </div>
        )}
      </Content>
    </Page>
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

/** Who sends the emails that do not choose a sender themselves. */
function Defaults({ data, reload }: { data: MailData; reload: () => void }) {
  const text = useWords(mailWords);
  const general = useWords(words);
  const { may } = useUser();
  const { senders, defaults } = data;
  const [marketing, setMarketing] = useState(defaults.marketing);
  const [service, setService] = useState(defaults.service);
  const { busy, run, problem } = useTask();
  const options = senders.map(({ id, name, address }) => ({
    value: id,
    label: name ? `${name} (${address})` : address,
  }));
  const labelOf = (id?: string) => options.find(({ value }) => value === id)?.label;

  async function save(event: FormEvent) {
    event.preventDefault();
    const json = { marketing, service, version: defaults.version };
    const reason = { text: general.reasonMail, action: general.save };
    if (!(await run(() => api('/mail/defaults', { method: 'PUT', json, reason })))) {
      return;
    }
    toast({ title: general.saved });
    reload();
  }

  return (
    <div className="border-t border-line pt-7">
      <Section title={text.defaults} intro={text.defaultsText}>
        {may('mail.edit') ? (
          <Form onSubmit={save}>
            {problem && <Notice tone="bad" title={problem} />}
            <SelectField
              label={text.forMarketing}
              options={options}
              value={marketing}
              onChange={setMarketing}
            />
            <SelectField
              label={text.forService}
              hint={text.forServiceHint}
              options={options}
              value={service}
              onChange={setService}
            />
            <Button
              busy={busy}
              disabled={marketing === defaults.marketing && service === defaults.service}
            >
              {general.save}
            </Button>
          </Form>
        ) : (
          <Details
            items={[
              { name: text.forMarketing, value: labelOf(marketing) },
              { name: text.forService, value: labelOf(service) },
            ]}
          />
        )}
      </Section>
    </div>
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
    <div className="border-t border-line pt-7">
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
                detail={[
                  count ? text.senderCount(count) : text.notUsed,
                  service.inEnv && text.inEnv,
                ]
                  .filter(Boolean)
                  .join(', ')}
                after={!service.saved && <Status tone="bad">{text.broken}</Status>}
              />
            );
          })}
        </List>
      </Section>
    </div>
  );
}

/** How fast emails to contacts go out. */
function Pace({ pace, reload }: { pace: MailData['pace']; reload: () => void }) {
  const text = useWords(words);
  const { number } = useLanguage();
  const { may } = useUser();
  const { perSecond, version, inEnv } = pace;
  const [typed, setTyped] = useState(String(perSecond));
  const { busy, run, error, problem, clear } = useTask();

  async function save(event: FormEvent) {
    event.preventDefault();
    const json = { perSecond: typed, version };
    if (!(await run(() => api('/mail/pace', { method: 'PUT', json })))) {
      return;
    }
    toast({ title: text.saved });
    reload();
  }

  return (
    <div className="border-t border-line pt-7">
      <Section title={text.mailPace} intro={text.mailPaceText}>
        {inEnv && <Notice>{text.fromEnv('MAIL_PER_SECOND')}</Notice>}
        {inEnv || !may('mail.edit') ? (
          <Details items={[{ name: text.perSecond, value: number(perSecond) }]} />
        ) : (
          <Form onSubmit={save}>
            {problem && error?.code !== 'bad-pace' && <Notice tone="bad" title={problem} />}
            <Field
              label={text.perSecond}
              hint={text.perSecondHint}
              error={error?.code === 'bad-pace' ? problem : undefined}
              name="per-second"
              inputMode="numeric"
              autoComplete="off"
              dir="ltr"
              maxLength={4}
              required
              value={typed}
              onChange={({ target }) => {
                clear();
                setTyped(target.value);
              }}
            />
            <Button busy={busy} disabled={typed.trim() === String(perSecond)}>
              {text.save}
            </Button>
          </Form>
        )}
      </Section>
    </div>
  );
}

/** After how many marketing emails a broadcast skips someone. */
function Limit({ limit, reload }: { limit: MailData['limit']; reload: () => void }) {
  const text = useWords(words);
  const { number } = useLanguage();
  const { may } = useUser();
  const { emails, days, version, inEnv } = limit;
  const [isOn, setIsOn] = useState(emails > 0);
  const [most, setMost] = useState(String(emails || 2));
  const [within, setWithin] = useState(String(days));
  const { busy, run, error, problem, clear } = useTask();
  const wrong = (code: string) => (error?.code === code ? problem : undefined);

  async function save(event: FormEvent) {
    event.preventDefault();
    // Without a limit, what is typed does not matter any more.
    const json = isOn
      ? { emails: most, days: within, version }
      : { emails: '0', days: String(days), version };
    if (!(await run(() => api('/mail/limit', { method: 'PUT', json })))) {
      return;
    }
    toast({ title: text.saved });
    reload();
  }

  const isSame = isOn
    ? most.trim() === String(emails) && within.trim() === String(days)
    : emails === 0;
  const typing = { inputMode: 'numeric', autoComplete: 'off', dir: 'ltr', maxLength: 3 } as const;
  return (
    <div className="border-t border-line pt-7">
      <Section title={text.mailLimit} intro={text.mailLimitText}>
        {inEnv && <Notice>{text.fromEnv('MAIL_LIMIT_EMAILS')}</Notice>}
        {inEnv || !may('mail.edit') ? (
          <Details
            items={
              emails
                ? [
                    { name: text.limitEmails, value: number(emails) },
                    { name: text.limitDays, value: number(days) },
                  ]
                : [{ name: text.mailLimit, value: text.isOff }]
            }
          />
        ) : (
          <Form onSubmit={save}>
            {problem && !error?.code?.startsWith('bad-limit') && (
              <Notice tone="bad" title={problem} />
            )}
            <Checkbox
              label={text.mailLimitOn}
              checked={isOn}
              onChange={({ target }) => {
                clear();
                setIsOn(target.checked);
              }}
            />
            {isOn && (
              <>
                <Field
                  {...typing}
                  label={text.limitEmails}
                  error={wrong('bad-limit-emails')}
                  name="limit-emails"
                  required
                  value={most}
                  onChange={({ target }) => {
                    clear();
                    setMost(target.value);
                  }}
                />
                <Field
                  {...typing}
                  label={text.limitDays}
                  hint={text.limitDaysHint}
                  error={wrong('bad-limit-days')}
                  name="limit-days"
                  required
                  value={within}
                  onChange={({ target }) => {
                    clear();
                    setWithin(target.value);
                  }}
                />
              </>
            )}
            <Button busy={busy} disabled={isSame}>
              {text.save}
            </Button>
          </Form>
        )}
      </Section>
    </div>
  );
}

/** What Vocator counts when someone opens or clicks. */
function Following({
  following,
  reload,
}: {
  following: MailData['following'];
  reload: () => void;
}) {
  const text = useWords(words);
  const { may } = useUser();
  const { inEnv, versions } = following;
  const [opens, setOpens] = useState(following.opens);
  const [clicks, setClicks] = useState(following.clicks);
  const { busy, run, problem } = useTask();
  const mayEdit = may('mail.edit');
  const names = [inEnv.opens && 'MAIL_OPENS', inEnv.clicks && 'MAIL_CLICKS'].filter(
    (name) => name !== false,
  );

  async function save(event: FormEvent) {
    event.preventDefault();
    const json = { opens, clicks, versions };
    if (!(await run(() => api('/mail/following', { method: 'PUT', json })))) {
      return;
    }
    toast({ title: text.saved });
    reload();
  }

  const read = [
    ...(inEnv.opens || !mayEdit ? [{ name: text.opens, value: text.opensWays[opens][0] }] : []),
    ...(inEnv.clicks || !mayEdit
      ? [{ name: text.clicksInNew, value: clicks === 'on' ? text.isOn : text.isOff }]
      : []),
  ];
  return (
    <div className="border-t border-line pt-7">
      <Section title={text.following} intro={text.followingText}>
        {names.map((name) => (
          <Notice key={name}>{text.fromEnv(name)}</Notice>
        ))}
        {read.length > 0 && <Details items={read} />}
        {read.length < 2 && mayEdit && (
          <Form onSubmit={save}>
            {problem && <Notice tone="bad" title={problem} />}
            {!inEnv.opens && (
              <Radios
                label={text.opens}
                options={(['person', 'totals', 'off'] as const).map((value) => {
                  const [label, detail] = text.opensWays[value];
                  return { value, label, detail };
                })}
                value={opens}
                onChange={setOpens}
              />
            )}
            {!inEnv.clicks && (
              <Checkbox
                label={text.clicksInNew}
                hint={text.clicksInNewHint}
                checked={clicks === 'on'}
                onChange={({ target }) => setClicks(target.checked ? 'on' : 'off')}
              />
            )}
            <Button busy={busy} disabled={opens === following.opens && clicks === following.clicks}>
              {text.save}
            </Button>
          </Form>
        )}
      </Section>
    </div>
  );
}
