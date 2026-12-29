import {
  DesktopIcon,
  DeviceMobileIcon,
  DotsThreeIcon,
  EnvelopeSimpleIcon,
  FingerprintIcon,
  KeyIcon,
  PencilSimpleIcon,
  PlusIcon,
  TrashIcon,
} from '@phosphor-icons/react';
import { useState, type ReactNode } from 'react';

import { api, useApi } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  DeleteDialog,
  Dialog,
  Field,
  IconButton,
  IconTile,
  List,
  ListItem,
  Menu,
  Section,
  Status,
  toast,
  useWords,
} from '@vocator/ui-kit';

import { BackupCodes, CodeField, useNewApp } from '../add-step.tsx';
import { readDevice } from '../device.ts';
import { addPasskey, canUsePasskeys } from '../passkeys.ts';
import { useQuickTask, useTask } from '../use-task.ts';
import { useWhen } from '../when.ts';
import { words } from '../words.ts';
import { SettingsPage } from './settings-pages.tsx';

interface Passkey {
  id: string;
  name: string;
  createdAt: string;
}

interface Device {
  id: string;
  createdAt: string;
  ipAddress: string | null;
  userAgent: string | null;
  current: boolean;
}

interface Security {
  app: boolean;
  byEmail: boolean;
  mayUseEmail: boolean;
  /** How many are left. Empty without a second step. */
  backupCodes: number | null;
  passkeys: Passkey[];
  sessions: Device[];
}

/** What a dialog on this screen is about. */
type Task =
  | { kind: 'email'; address: string }
  | { kind: 'codes'; codes: string[] }
  | { kind: 'passkey'; passkey?: Passkey }
  | { kind: 'remove'; path: string; title: string; text: string; reason: string };

export function SecurityPage() {
  const text = useWords(words);
  const security = useApi<Security>('/security');
  const [task, setTask] = useState<Task>();
  const quickly = useQuickTask();

  function done(message: string) {
    setTask(undefined);
    security.reload();
    toast({ title: message });
  }

  /** After something new. The first time there are codes to keep. */
  function added(message: string, codes?: string[]) {
    done(message);
    if (codes) {
      setTask({ kind: 'codes', codes });
    }
  }

  const newApp = useNewApp((codes) => added(text.appAdded, codes));
  const startApp = () => quickly(newApp.start);

  const startEmail = () =>
    quickly(async () => {
      const reason = { text: text.reasonEmailCodes, action: text.goOn };
      const { email } = await api<{ email: string }>('/security/email', { json: {}, reason });
      setTask({ kind: 'email', address: email });
    });

  const newCodes = () =>
    quickly(async () => {
      const reason = { text: text.reasonCodes, action: text.makeNewCodes };
      const { backupCodes } = await api<{ backupCodes: string[] }>('/security/backup-codes', {
        json: {},
        reason,
      });
      added(text.codesMade, backupCodes);
    });

  const end = (path: string, message: string) =>
    quickly(async () => {
      await api(path, { method: 'DELETE' });
      done(message);
    });

  return (
    <SettingsPage of="account" intro={text.securityIntro}>
      <Content {...security}>
        {({ app, byEmail, mayUseEmail, backupCodes, passkeys, sessions }) => (
          <div className="flex max-w-[680px] flex-col gap-8 [&>*+*]:border-t [&>*+*]:border-line [&>*+*]:pt-7">
            <Section title={text.secondStep} intro={text.secondStepIntro}>
              <List>
                <Line
                  icon={DeviceMobileIcon}
                  title={text.app}
                  on={app}
                  detail={text.appText}
                  button={
                    app ? (
                      <Button
                        kind="second"
                        aria-label={text.removeAppQuestion}
                        onClick={() =>
                          setTask({
                            kind: 'remove',
                            path: '/security/app',
                            title: text.removeAppQuestion,
                            text: text.removeAppText,
                            reason: text.reasonRemoveApp,
                          })
                        }
                      >
                        {text.remove}
                      </Button>
                    ) : (
                      <Button kind="second" busy={newApp.busy} onClick={startApp}>
                        {text.addApp}
                      </Button>
                    )
                  }
                />
                {(mayUseEmail || byEmail) && (
                  <Line
                    icon={EnvelopeSimpleIcon}
                    title={text.emailCodes}
                    on={byEmail}
                    detail={text.emailCodesText}
                    button={
                      byEmail ? (
                        <Button
                          kind="second"
                          aria-label={text.removeEmailQuestion}
                          onClick={() =>
                            setTask({
                              kind: 'remove',
                              path: '/security/email',
                              title: text.removeEmailQuestion,
                              text: text.removeEmailText,
                              reason: text.reasonRemoveEmail,
                            })
                          }
                        >
                          {text.remove}
                        </Button>
                      ) : (
                        <Button kind="second" onClick={startEmail}>
                          {text.useEmailCodes}
                        </Button>
                      )
                    }
                  />
                )}
                {backupCodes !== null && (
                  <Line
                    icon={KeyIcon}
                    title={text.backupCodes}
                    detail={text.codesLeft(backupCodes)}
                    button={
                      <Button kind="second" onClick={newCodes}>
                        {text.makeNewCodes}
                      </Button>
                    }
                  />
                )}
              </List>
            </Section>

            <Section
              title={text.passkeys}
              intro={text.passkeyText}
              actions={
                canUsePasskeys() && (
                  <Button
                    kind="second"
                    icon={PlusIcon}
                    onClick={() => setTask({ kind: 'passkey' })}
                  >
                    {text.addPasskey}
                  </Button>
                )
              }
            >
              {!canUsePasskeys() && <p className="text-text-muted">{text.noPasskeysHere}</p>}
              {passkeys.length > 0 && (
                <List>
                  {passkeys.map((passkey) => (
                    <PasskeyLine
                      key={passkey.id}
                      passkey={passkey}
                      onRename={() => setTask({ kind: 'passkey', passkey })}
                      onRemove={() =>
                        setTask({
                          kind: 'remove',
                          path: `/security/passkeys/${passkey.id}`,
                          title: text.removeQuestion(passkey.name),
                          text: text.removePasskeyText,
                          reason: text.reasonRemovePasskey,
                        })
                      }
                    />
                  ))}
                </List>
              )}
            </Section>

            <Section
              title={text.devices}
              intro={text.devicesIntro}
              actions={
                sessions.length > 1 && (
                  <Button
                    kind="second"
                    onClick={() => end('/security/sessions', text.signedOutElsewhere)}
                  >
                    {text.signOutElsewhere}
                  </Button>
                )
              }
            >
              <List>
                {sessions.map((device) => (
                  <DeviceLine
                    key={device.id}
                    device={device}
                    onEnd={() => end(`/security/sessions/${device.id}`, text.deviceSignedOut)}
                  />
                ))}
              </List>
            </Section>
          </div>
        )}
      </Content>

      <Dialog
        large
        open={Boolean(newApp.app)}
        onClose={newApp.stop}
        onSubmit={newApp.confirm}
        title={text.addApp}
        intro={text.addAppText}
        actions={
          <>
            <Button type="button" kind="second" onClick={newApp.stop}>
              {text.cancel}
            </Button>
            <Button busy={newApp.busy}>{text.addApp}</Button>
          </>
        }
      >
        {newApp.fields}
      </Dialog>
      {task?.kind === 'email' && (
        <EmailDialog
          address={task.address}
          onClose={() => setTask(undefined)}
          onAdded={(codes) => added(text.emailCodesOn, codes)}
        />
      )}
      {task?.kind === 'passkey' && (
        <PasskeyDialog
          passkey={task.passkey}
          onClose={() => setTask(undefined)}
          onRenamed={() => done(text.saved)}
          onAdded={(codes) => added(text.passkeyAdded, codes)}
        />
      )}
      {task?.kind === 'codes' && (
        <Dialog
          large
          open
          onClose={() => setTask(undefined)}
          icon={KeyIcon}
          tone="wine"
          title={text.keepCodes}
          intro={text.keepCodesText}
          actions={<Button onClick={() => setTask(undefined)}>{text.keptCodes}</Button>}
        >
          <BackupCodes codes={task.codes} />
        </Dialog>
      )}
      {task?.kind === 'remove' && (
        <RemoveDialog
          {...task}
          onClose={() => setTask(undefined)}
          onRemoved={() => done(text.removed)}
        />
      )}
    </SettingsPage>
  );
}

/** On a phone, the button goes below the text. */
function Line({
  icon,
  title,
  detail,
  on,
  button,
}: {
  icon: typeof KeyIcon;
  title: string;
  detail: string;
  on?: boolean;
  button: ReactNode;
}) {
  const text = useWords(words);
  return (
    <li className="flex items-center gap-3.5 py-3.5 max-sm:flex-wrap">
      <IconTile icon={icon} />
      <div className="min-w-0 grow max-sm:basis-[60%]">
        <p className="flex flex-wrap items-center gap-x-3 font-semibold">
          {title}
          {on && <Status tone="good">{text.isOn}</Status>}
        </p>
        <p className="text-small text-text-muted">{detail}</p>
      </div>
      <div className="shrink-0 max-sm:w-full max-sm:ps-[54px]">{button}</div>
    </li>
  );
}

function PasskeyLine({
  passkey,
  onRename,
  onRemove,
}: {
  passkey: Passkey;
  onRename: () => void;
  onRemove: () => void;
}) {
  const text = useWords(words);
  const when = useWhen();
  return (
    <ListItem
      before={<IconTile icon={FingerprintIcon} />}
      title={passkey.name}
      detail={text.addedOn(when.day(passkey.createdAt))}
      after={
        <Menu
          align="end"
          items={[
            { label: text.changeName, icon: PencilSimpleIcon, onSelect: onRename },
            { label: text.remove, icon: TrashIcon, danger: true, onSelect: onRemove },
          ]}
          trigger={(open) => (
            <IconButton {...open} icon={DotsThreeIcon} label={text.moreFor(passkey.name)} />
          )}
        />
      }
    />
  );
}

function DeviceLine({ device, onEnd }: { device: Device; onEnd: () => void }) {
  const text = useWords(words);
  const when = useWhen();
  const about = readDevice(device.userAgent);
  const name = text.deviceName(about);
  const since = text.signedInOn(when.day(device.createdAt));
  return (
    <ListItem
      before={<IconTile icon={about.phone ? DeviceMobileIcon : DesktopIcon} />}
      title={name}
      detail={[since, device.ipAddress].filter(Boolean).join(' · ')}
      after={
        device.current ? (
          <Status tone="good">{text.thisDevice}</Status>
        ) : (
          <Button kind="quiet" aria-label={text.signOutDevice(name, since)} onClick={onEnd}>
            {text.logOut}
          </Button>
        )
      }
    />
  );
}

function EmailDialog({
  address,
  onClose,
  onAdded,
}: {
  address: string;
  onClose: () => void;
  onAdded: (backupCodes?: string[]) => void;
}) {
  const text = useWords(words);
  const [code, setCode] = useState('');
  const { busy, run, problem } = useTask();

  const confirm = () =>
    run(async () => {
      const json = { code: code.replace(/\s/g, '') };
      const reason = { text: text.reasonEmailCodes, action: text.goOn };
      const answer = await api<{ backupCodes?: string[] }>('/security/email/confirm', {
        json,
        reason,
      });
      onAdded(answer.backupCodes);
    });

  return (
    <Dialog
      width="small"
      large
      open
      onClose={onClose}
      onSubmit={confirm}
      icon={EnvelopeSimpleIcon}
      tone="wine"
      title={text.lookInInbox}
      intro={text.codeSentTo(address)}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {text.cancel}
          </Button>
          <Button busy={busy}>{text.useEmailCodes}</Button>
        </>
      }
    >
      <CodeField autoFocus label={text.code} value={code} onType={setCode} error={problem} />
    </Dialog>
  );
}

/** For a new passkey, and for another name. */
function PasskeyDialog({
  passkey,
  onClose,
  onRenamed,
  onAdded,
}: {
  passkey?: Passkey;
  onClose: () => void;
  onRenamed: () => void;
  onAdded: (backupCodes?: string[]) => void;
}) {
  const text = useWords(words);
  const [name, setName] = useState(
    passkey?.name ?? text.deviceName(readDevice(navigator.userAgent)),
  );
  const { busy, run, problem } = useTask();

  const save = () =>
    run(async () => {
      if (!passkey) {
        const reason = { text: text.reasonPasskey, action: text.goOn };
        return onAdded((await addPasskey(name, reason)).backupCodes);
      }
      const reason = { text: text.reasonRenamePasskey, action: text.save };
      await api(`/security/passkeys/${passkey.id}`, { method: 'PUT', json: { name }, reason });
      onRenamed();
    });

  return (
    <Dialog
      large
      open
      onClose={onClose}
      onSubmit={save}
      title={passkey ? text.changeName : text.addPasskey}
      intro={passkey ? undefined : text.addPasskeyText}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {text.cancel}
          </Button>
          <Button busy={busy}>{passkey ? text.save : text.goOn}</Button>
        </>
      }
    >
      <Field
        label={text.name}
        hint={text.passkeyNameHint}
        height={44}
        autoFocus
        autoComplete="off"
        maxLength={100}
        required
        value={name}
        error={problem}
        onChange={(event) => setName(event.target.value)}
      />
    </Dialog>
  );
}

function RemoveDialog({
  path,
  title,
  text: explanation,
  reason,
  onClose,
  onRemoved,
}: Extract<Task, { kind: 'remove' }> & { onClose: () => void; onRemoved: () => void }) {
  const text = useWords(words);
  const { busy, run, problem } = useTask();
  return (
    <DeleteDialog
      open
      busy={busy}
      onClose={onClose}
      onDelete={async () => {
        const about = { text: reason, action: text.remove };
        if (await run(() => api(path, { method: 'DELETE', reason: about }))) {
          onRemoved();
        }
      }}
      title={title}
      deleteLabel={text.remove}
    >
      {problem ?? explanation}
    </DeleteDialog>
  );
}
