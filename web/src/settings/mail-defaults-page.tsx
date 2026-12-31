import { useState } from 'react';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Checkbox,
  Content,
  Field,
  Radios,
  Section,
  SelectField,
  SettingRow,
  SettingRows,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { LineRow, useGeneral } from './general-settings.tsx';
import type { MailData } from './mail-data.ts';
import { mailWords } from './mail-words.ts';
import { SettingDialog, type SettingDraft } from './setting-dialog.tsx';
import { SettingsPage } from './settings-pages.tsx';

/** What counts for every email that does not say it itself. */
export function MailDefaultsPage() {
  const text = useWords(words);
  const { may } = useUser();
  return (
    <SettingsPage of="email" intro={text.mailIntro}>
      <div className="flex flex-col gap-9">
        {may('mail.view') && <MailDefaults />}
        {may('general.view') && <Lines />}
      </div>
    </SettingsPage>
  );
}

type Task = 'marketing' | 'service' | 'pace' | 'limit' | 'opens' | 'clicks';

function MailDefaults() {
  const text = useWords(words);
  const own = useWords(mailWords);
  const { number } = useLanguage();
  const { may } = useUser();
  const mail = useApi<MailData>('/mail');
  const [task, setTask] = useState<Task>();
  const edit = (task: Task) => (may('mail.edit') ? () => setTask(task) : undefined);
  const close = () => setTask(undefined);
  return (
    <Content {...mail} kind="form">
      {(data) => {
        const { senders, defaults, pace, limit, following } = data;
        const senderOf = (id?: string) => {
          const sender = senders.find((sender) => sender.id === id);
          return <bdi>{sender?.name || sender?.address}</bdi>;
        };
        const dialog = { data, onClose: close, onSaved: mail.reload };
        return (
          <div className="flex flex-col gap-9">
            {senders.length > 1 && (
              <Section title={own.defaults} intro={own.defaultsText}>
                <SettingRows>
                  <SettingRow
                    name={own.forMarketing}
                    value={senderOf(defaults.marketing)}
                    onEdit={edit('marketing')}
                  />
                  <SettingRow
                    name={own.forService}
                    note={own.forServiceNote}
                    value={senderOf(defaults.service)}
                    onEdit={edit('service')}
                  />
                </SettingRows>
              </Section>
            )}
            <Section title={text.limits}>
              <SettingRows>
                <SettingRow
                  name={text.mailPace}
                  note={text.mailPaceNote}
                  value={text.paceValue(number(pace.perSecond))}
                  env={pace.inEnv ? 'MAIL_PER_SECOND' : undefined}
                  onEdit={edit('pace')}
                />
                <SettingRow
                  name={text.mailLimit}
                  note={text.mailLimitNote}
                  value={
                    limit.emails
                      ? text.limitValue(
                          ...([limit.emails, number(limit.emails)] as const),
                          ...([limit.days, number(limit.days)] as const),
                        )
                      : text.isOff
                  }
                  env={limit.inEnv ? 'MAIL_LIMIT_EMAILS' : undefined}
                  onEdit={edit('limit')}
                />
              </SettingRows>
            </Section>
            <Section title={text.following} intro={text.followingText}>
              <SettingRows>
                <SettingRow
                  name={text.opens}
                  value={text.opensWays[following.opens][0]}
                  env={following.inEnv.opens ? 'MAIL_OPENS' : undefined}
                  onEdit={edit('opens')}
                />
                <SettingRow
                  name={text.clicksNew}
                  value={following.clicks === 'on' ? text.isOn : text.isOff}
                  env={following.inEnv.clicks ? 'MAIL_CLICKS' : undefined}
                  onEdit={edit('clicks')}
                />
              </SettingRows>
            </Section>
            {(task === 'marketing' || task === 'service') && (
              <DefaultDialog {...dialog} which={task} />
            )}
            {task === 'pace' && <PaceDialog {...dialog} />}
            {task === 'limit' && <LimitDialog {...dialog} />}
            {(task === 'opens' || task === 'clicks') && (
              <FollowingDialog {...dialog} which={task} />
            )}
          </div>
        );
      }}
    </Content>
  );
}

/** The line at the bottom of marketing emails. It is one of the general settings. */
function Lines() {
  const text = useWords(words);
  const general = useGeneral();
  return (
    <Section title={text.unsubscribeLines} intro={text.unsubscribeLinesText}>
      <Content {...general} kind="form">
        {(data) => (
          <SettingRows>
            <LineRow data={data} reload={general.reload} />
          </SettingRows>
        )}
      </Content>
    </Section>
  );
}

interface DialogProps {
  data: MailData;
  onClose: () => void;
  onSaved: () => void;
}

/** Who sends the emails that do not choose a sender themselves. */
function DefaultDialog({
  which,
  data: { senders, defaults },
  ...props
}: DialogProps & { which: 'marketing' | 'service' }) {
  const text = useWords(words);
  const own = useWords(mailWords);
  const [sender, setSender] = useState(defaults[which]);
  const { busy, run, problem } = useTask();
  const title = which === 'marketing' ? own.forMarketing : own.forService;
  const reason = { text: text.reasonMail, action: text.save };
  const json = { ...defaults, [which]: sender };
  return (
    <SettingDialog
      {...props}
      title={title}
      draft={{
        ...{ busy, problem },
        isSame: sender === defaults[which],
        save: () => run(() => api('/mail/defaults', { method: 'PUT', json, reason })),
        fields: (
          <SelectField
            label={own.defaultSender}
            hint={which === 'service' ? own.forServiceHint : undefined}
            options={senders.map(({ id, name, address }) => ({
              value: id,
              label: name ? `${name} (${address})` : address,
            }))}
            value={sender}
            onChange={setSender}
          />
        ),
      }}
    />
  );
}

/** How fast emails to contacts go out. */
export function usePaceDraft({ perSecond, version }: MailData['pace']): SettingDraft {
  const text = useWords(words);
  const [typed, setTyped] = useState(String(perSecond));
  const { busy, run, error, problem, clear } = useTask();
  const isBad = error?.code === 'bad-pace';
  return {
    busy,
    problem: isBad ? undefined : problem,
    isSame: typed.trim() === String(perSecond),
    save: () =>
      run(() => api('/mail/pace', { method: 'PUT', json: { perSecond: typed, version } })),
    fields: (
      <Field
        label={text.perSecond}
        hint={text.perSecondHint}
        error={isBad ? problem : undefined}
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
    ),
  };
}

function PaceDialog({ data, ...props }: DialogProps) {
  const text = useWords(words);
  const draft = usePaceDraft(data.pace);
  return <SettingDialog {...props} title={text.mailPace} intro={text.mailPaceText} draft={draft} />;
}

/** After how many marketing emails a broadcast skips someone. */
export function useLimitDraft({ emails, days, version }: MailData['limit']): SettingDraft {
  const text = useWords(words);
  const [isOn, setIsOn] = useState(emails > 0);
  const [most, setMost] = useState(String(emails || 2));
  const [within, setWithin] = useState(String(days));
  const { busy, run, error, problem, clear } = useTask();
  const wrong = (code: string) => (error?.code === code ? problem : undefined);
  const typing = { inputMode: 'numeric', autoComplete: 'off', dir: 'ltr', maxLength: 3 } as const;
  // Without a limit, what is typed does not matter any more.
  const json = isOn
    ? { emails: most, days: within, version }
    : { emails: '0', days: String(days), version };
  return {
    busy,
    problem: error?.code?.startsWith('bad-limit') ? undefined : problem,
    isSame: isOn ? most.trim() === String(emails) && within.trim() === String(days) : emails === 0,
    save: () => run(() => api('/mail/limit', { method: 'PUT', json })),
    fields: (
      <>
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
      </>
    ),
  };
}

function LimitDialog({ data, ...props }: DialogProps) {
  const text = useWords(words);
  const draft = useLimitDraft(data.limit);
  return (
    <SettingDialog {...props} title={text.mailLimit} intro={text.mailLimitText} draft={draft} />
  );
}

/** What Vocator counts when someone opens or clicks. */
function FollowingDialog({
  which,
  data: { following },
  ...props
}: DialogProps & { which: 'opens' | 'clicks' }) {
  const text = useWords(words);
  const { versions } = following;
  const [opens, setOpens] = useState(following.opens);
  const [clicks, setClicks] = useState(following.clicks);
  const { busy, run, problem } = useTask();
  return (
    <SettingDialog
      {...props}
      title={which === 'opens' ? text.opens : text.clicksNew}
      draft={{
        ...{ busy, problem },
        isSame: opens === following.opens && clicks === following.clicks,
        save: () =>
          run(() => api('/mail/following', { method: 'PUT', json: { opens, clicks, versions } })),
        fields:
          which === 'opens' ? (
            <>
              <Radios
                label={text.opens}
                options={(['person', 'totals', 'off'] as const).map((value) => {
                  const [label, detail] = text.opensWays[value];
                  return { value, label, detail };
                })}
                value={opens}
                onChange={setOpens}
              />
              <p className="text-small text-text-muted">{text.opensAtService}</p>
            </>
          ) : (
            <Checkbox
              label={text.clicksInNew}
              hint={text.clicksInNewHint}
              checked={clicks === 'on'}
              onChange={({ target }) => setClicks(target.checked ? 'on' : 'off')}
            />
          ),
      }}
    />
  );
}
