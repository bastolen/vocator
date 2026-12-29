import {
  DotsThreeIcon,
  EnvelopeSimpleIcon,
  LinkSimpleIcon,
  PencilSimpleIcon,
  ProhibitIcon,
  ShieldSlashIcon,
  SignInIcon,
  TrashIcon,
  UserIcon,
  UserPlusIcon,
} from '@phosphor-icons/react';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Avatar,
  Button,
  Code,
  Content,
  DeleteDialog,
  Dialog,
  Field,
  IconButton,
  Menu,
  Notice,
  Person,
  QuickChoice,
  Radios,
  SelectField,
  Status,
  Table,
  toast,
  useLanguage,
  useWords,
  type MenuItem,
} from '@vocator/ui-kit';

import { appWords } from '../apps/words.ts';
import { sure } from '../sure.ts';
import { usePhone } from '../use-phone.ts';
import { useRoleName } from '../use-role-name.ts';
import { useQuickTask, useTask } from '../use-task.ts';
import { useWhen } from '../when.ts';
import { words } from '../words.ts';
import { EmailRequests } from './email-requests.tsx';
import type { Role } from './roles-page.tsx';
import { SettingsPage } from './settings-pages.tsx';

/** A role that this person may give to others. */
type GivenRole = Pick<Role, 'id' | 'name' | 'description' | 'admin'>;

interface User {
  id: string;
  name: string;
  email: string;
  roleId: string;
  role: string;
  admin: boolean;
  active: boolean;
  /** Whether they still have to use their invitation. */
  invited: boolean;
  invitedAt: string | null;
  lastSeenAt: string | null;
  /** Whether their role leaves room to change them. Never for an administrator, except by another. */
  mayManage: boolean;
  /** Whether they use one besides their password. Only administrators get to know this. */
  secondStep?: boolean;
}

interface NewLink {
  id: string;
  link: string;
  emailed: boolean;
}

/** What a dialog on this screen is about. */
type Task = { kind: 'invite' } | { kind: 'change' | 'reset' | 'delete'; user: User };

const firstName = (user: User) => sure(user.name.split(' ')[0]);

/** The users of Vocator, with their role, their access and the links to log in. */
export function UsersPage({
  canEmail,
  reloadSession,
}: {
  canEmail: boolean;
  reloadSession: () => void;
}) {
  const text = useWords(words);
  const phone = usePhone();
  const users = useApi<User[]>('/users');
  const roles = useApi<GivenRole[]>('/users/roles').data ?? [];
  const [task, setTask] = useState<Task>();
  const [link, setLink] = useState<string>();
  const navigate = useNavigate();
  const me = useUser();
  const roleName = useRoleName();
  const quickly = useQuickTask();
  const done = () => setTask(undefined);

  const put = (user: User, change: Partial<User>, action: string, reason: string) => {
    const { name, email, roleId, active } = { ...user, ...change };
    return api(`/users/${user.id}`, {
      method: 'PUT',
      json: { name, email, roleId, active },
      reason: { text: reason, action },
    });
  };

  const changeRole = (user: User, roleId: string) =>
    quickly(async () => {
      const role = roleName(sure(roles.find(({ id }) => id === roleId)));
      const reason = text.reasonRole(firstName(user), role);
      await put(user, { roleId }, text.changeTheRole, reason);
      users.reload();
      toast({ title: text.roleChanged(user.name, role) });
    });

  const switchUser = (user: User, active: boolean) =>
    quickly(async () => {
      const [action, reason] = active
        ? [text.switchOn, text.reasonSwitchOn(user.name)]
        : [text.switchOff, text.reasonSwitchOff(user.name)];
      await put(user, { active }, action, reason);
      users.reload();
      toast({ title: active ? text.switchedOnNow(user.name) : text.switchedOffNow(user.name) });
    });

  const makeLink = (user: User, send: boolean) =>
    quickly(async () => {
      const action = send ? text.sendLink : text.copyLink;
      const reason = { text: text.reasonLink(user.name), action };
      const made = await api<NewLink>(`/users/${user.id}/link`, { json: { send }, reason });
      users.reload();
      if (made.emailed) {
        toast({ title: text.linkSentTo(user.email) });
      } else {
        await passOn(made.link);
      }
    });

  /** Puts the link on the clipboard. Not every browser allows that, so otherwise it is shown. */
  async function passOn(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      toast({ title: text.linkCopied, detail: text.linkWorks });
    } catch {
      setLink(link);
    }
  }

  const canEdit = (user: User) => user.mayManage && me.may('users.edit');

  /** Also someone who may do more, but an administrator only by another. */
  const canDelete = (user: User) => me.may('users.delete') && (me.admin || !user.admin);

  /** Empty when there is nothing that this person may do. */
  function actions(user: User): MenuItem[] {
    if (user.id === me.id) {
      const onSelect = () => navigate('/settings/account');
      return [{ label: text.yourAccount, icon: UserIcon, onSelect }];
    }
    const first: MenuItem[] = [];
    const last: MenuItem[] = [];
    if (canEdit(user)) {
      first.push({
        label: text.change,
        icon: PencilSimpleIcon,
        onSelect: () => setTask({ kind: 'change', user }),
      });
      last.push(
        user.active
          ? { label: text.switchOff, icon: ProhibitIcon, onSelect: () => switchUser(user, false) }
          : { label: text.switchOn, icon: SignInIcon, onSelect: () => switchUser(user, true) },
      );
    }
    if (user.active && canEdit(user)) {
      if (canEmail) {
        first.push({
          label: user.invited ? text.inviteAgain : text.sendPasswordLink,
          icon: EnvelopeSimpleIcon,
          onSelect: () => makeLink(user, true),
        });
      }
      first.push({
        label: user.invited ? text.copyLink : text.copyPasswordLink,
        icon: LinkSimpleIcon,
        onSelect: () => makeLink(user, false),
      });
    }
    if (me.admin && user.secondStep) {
      first.push({
        label: text.resetStep,
        icon: ShieldSlashIcon,
        onSelect: () => setTask({ kind: 'reset', user }),
      });
    }
    if (canDelete(user)) {
      last.push({
        label: text.delete,
        icon: TrashIcon,
        danger: true,
        onSelect: () => setTask({ kind: 'delete', user }),
      });
    }
    return first.length && last.length ? [...first, 'divider', ...last] : [...first, ...last];
  }

  const invite = () => setTask({ kind: 'invite' });
  return (
    <SettingsPage
      of="users"
      intro={phone ? undefined : text.usersIntro}
      actions={
        !me.may('users.edit') ? undefined : phone ? (
          <IconButton
            label={text.inviteSomeone}
            icon={UserPlusIcon}
            onClick={invite}
            className="bg-action! text-on-action"
          />
        ) : (
          <Button icon={UserPlusIcon} onClick={invite}>
            {text.inviteSomeone}
          </Button>
        )
      }
    >
      {me.may('users.edit') && (
        <EmailRequests
          onApproved={() => {
            users.reload();
            reloadSession();
          }}
        />
      )}
      <Content {...users}>
        {(users) =>
          phone ? (
            <PhoneList users={users} actions={actions} />
          ) : (
            <Table
              roomy
              label={text.users}
              rows={users}
              rowId={({ id }) => id}
              columns={[
                {
                  id: 'name',
                  title: text.name,
                  width: '36%',
                  cell: (user) => (
                    <Person
                      name={user.name}
                      note={user.id === me.id ? text.you : undefined}
                      detail={user.email}
                      off={!user.active}
                    />
                  ),
                },
                {
                  id: 'role',
                  title: text.role,
                  width: '18%',
                  cell: (user) =>
                    user.id === me.id || !canEdit(user) ? (
                      <b className="font-semibold">{roleName({ ...user, name: user.role })}</b>
                    ) : (
                      <QuickChoice
                        label={text.roleOf(user.name)}
                        value={user.roleId}
                        options={roles.map((role) => ({ value: role.id, label: roleName(role) }))}
                        onChange={(roleId) => changeRole(user, roleId)}
                      />
                    ),
                },
                {
                  id: 'access',
                  title: text.access,
                  width: '20%',
                  cell: (user) => (
                    <span className="flex flex-col items-start">
                      <Access user={user} />
                      {user.active && user.invited && canEdit(user) && (
                        <button
                          type="button"
                          aria-label={text.copyLinkFor(user.name)}
                          onClick={() => makeLink(user, false)}
                          className="min-h-6 rounded-tag ps-[21px] text-small font-semibold text-link hover:underline"
                        >
                          {text.copyLink}
                        </button>
                      )}
                    </span>
                  ),
                },
                {
                  id: 'seen',
                  title: text.lastHere,
                  width: '19%',
                  cell: (user) => <LastHere user={user} />,
                },
                {
                  id: 'more',
                  title: text.actions,
                  hideTitle: true,
                  width: '7%',
                  cell: (user) => {
                    const items = actions(user);
                    if (!items.length) {
                      return null;
                    }
                    return (
                      <Menu
                        align="end"
                        items={items}
                        trigger={(open) => (
                          <IconButton
                            {...open}
                            icon={DotsThreeIcon}
                            label={text.moreFor(user.name)}
                          />
                        )}
                      />
                    );
                  },
                },
              ]}
            />
          )
        }
      </Content>
      {me.may('users.edit') && (
        <p className="-mt-2 text-text-muted max-sm:hidden">{text.switchingOff}</p>
      )}

      <Dialog
        width="medium"
        open={Boolean(link)}
        onClose={() => setLink(undefined)}
        title={text.passOnLink}
        intro={text.linkWorks}
        actions={<Button onClick={() => setLink(undefined)}>{text.done}</Button>}
      >
        <Code>{link ?? ''}</Code>
      </Dialog>
      {task?.kind === 'invite' && roles.length > 0 && (
        <InviteDialog
          roles={roles}
          canEmail={canEmail}
          onClose={done}
          onInvited={async ({ link, emailed }, email, send) => {
            done();
            users.reload();
            if (emailed) {
              return void toast({ title: text.invitationSentTo(email) });
            }
            if (send) {
              toast({ kind: 'wait', title: text.couldNotEmail });
            }
            await passOn(link);
          }}
        />
      )}
      {task?.kind === 'change' && (
        <ChangeDialog
          user={task.user}
          roles={roles}
          onClose={done}
          onSave={async (change) => {
            await put(task.user, change, text.save, text.reasonChange(task.user.name));
            done();
            users.reload();
            reloadSession();
            toast({ title: text.saved });
          }}
        />
      )}
      {task?.kind === 'reset' && (
        <ResetStep
          user={task.user}
          onClose={done}
          onReset={() => {
            done();
            users.reload();
            toast({ title: text.stepReset(task.user.name) });
          }}
        />
      )}
      {task?.kind === 'delete' && (
        <DeleteUser
          user={task.user}
          onClose={done}
          onDeleted={() => {
            done();
            users.reload();
            toast({ title: text.deleted(task.user.name) });
          }}
        />
      )}
    </SettingsPage>
  );
}

function Access({ user, short }: { user: User; short?: boolean }) {
  const text = useWords(words);
  const when = useWhen();
  if (!user.active) {
    return <Status tone="quiet">{text.switchedOff}</Status>;
  }
  if (!user.invited) {
    return <Status tone="good">{text.canLogIn}</Status>;
  }
  return (
    <Status tone="wait">
      {user.invitedAt && !short ? text.invitedOn(when.day(user.invitedAt)) : text.invited}
    </Status>
  );
}

function LastHere({ user, short }: { user: User; short?: boolean }) {
  const text = useWords(words);
  const when = useWhen();
  return (
    <span className="text-text-muted">
      {user.lastSeenAt ? when.moment(user.lastSeenAt, short) : text.notYet}
    </span>
  );
}

/** On a phone, a row opens the menu with what you can do, if there is anything. */
function PhoneList({ users, actions }: { users: User[]; actions: (user: User) => MenuItem[] }) {
  const roleName = useRoleName();
  const row = 'flex min-h-[75px] w-full items-center gap-3 px-4 py-2 text-start -outline-offset-2';
  const about = (user: User) => (
    <>
      <Avatar name={user.name} size={46} off={!user.active} />
      <span className="min-w-0 grow">
        <span className="block text-base font-semibold">
          <bdi>{user.name}</bdi>
        </span>
        <span className="text-small text-text-muted">{roleName({ ...user, name: user.role })}</span>
      </span>
      <span className="shrink-0 text-small">
        {user.active && !user.invited ? (
          <LastHere short user={user} />
        ) : (
          <Access short user={user} />
        )}
      </span>
    </>
  );
  return (
    <ul className="-mx-4 divide-y divide-line border-y border-line">
      {users.map((user) => {
        const items = actions(user);
        return (
          <li key={user.id}>
            {items.length ? (
              <Menu
                align="end"
                items={items}
                trigger={(open) => (
                  <button type="button" {...open} className={row}>
                    {about(user)}
                  </button>
                )}
              />
            ) : (
              <div className={row}>{about(user)}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function InviteDialog({
  roles,
  canEmail,
  onClose,
  onInvited,
}: {
  roles: GivenRole[];
  canEmail: boolean;
  onClose: () => void;
  onInvited: (made: NewLink, email: string, send: boolean) => void;
}) {
  const text = useWords(words);
  const roleName = useRoleName();
  const [email, setEmail] = useState('');
  const [chosen, setChosen] = useState<string>();
  // Not the administrator by accident, when there is another role.
  const roleId = chosen ?? (roles.find(({ admin }) => !admin) ?? roles[0])?.id;
  const { busy, run, problem } = useTask();

  async function invite(send: boolean) {
    const action = send ? text.sendInvitation : text.copyLink;
    const reason = { text: text.reasonInvite(email), action };
    let made = undefined as NewLink | undefined;
    const work = async () => {
      made = await api<NewLink>('/users', { json: { email, roleId, send }, reason });
    };
    if (await run(work)) {
      onInvited(sure(made), email, send);
    }
  }

  return (
    <Dialog
      large
      open
      onClose={onClose}
      onSubmit={() => invite(canEmail)}
      title={text.inviteSomeone}
      actions={
        <>
          {canEmail && (
            <Button
              type="button"
              kind="quiet"
              icon={LinkSimpleIcon}
              className="sm:me-auto"
              onClick={(event) => {
                if (sure(event.currentTarget.form).reportValidity()) {
                  void invite(false);
                }
              }}
            >
              {text.copyLinkInstead}
            </Button>
          )}
          <Button type="button" kind="second" onClick={onClose}>
            {text.cancel}
          </Button>
          <Button busy={busy}>{canEmail ? text.sendInvitation : text.copyLink}</Button>
        </>
      }
    >
      <Field
        label={text.email}
        type="email"
        autoComplete="off"
        height={44}
        autoFocus
        required
        value={email}
        error={problem}
        onChange={(event) => setEmail(event.target.value)}
      />
      <Radios
        detailBeside
        label={text.role}
        value={roleId ?? ''}
        onChange={setChosen}
        options={[...roles]
          .sort((one, other) => Number(one.admin) - Number(other.admin))
          .map((role) => ({
            value: role.id,
            label: roleName(role),
            detail: role.admin ? text.administratorText : role.description,
          }))}
      />
      <p className="rounded-[10px] bg-surface-tint px-4 py-3.5">
        {canEmail ? text.inviteNote : text.inviteNoteNoEmail}
      </p>
    </Dialog>
  );
}

function ChangeDialog({
  user,
  roles,
  onClose,
  onSave,
}: {
  user: User;
  roles: GivenRole[];
  onClose: () => void;
  onSave: (change: Pick<User, 'name' | 'email' | 'roleId'>) => Promise<void>;
}) {
  const text = useWords(words);
  const roleName = useRoleName();
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [roleId, setRoleId] = useState(user.roleId);
  const { busy, run, problem } = useTask();
  return (
    <Dialog
      large
      open
      onClose={onClose}
      onSubmit={() => run(() => onSave({ name, email, roleId }))}
      title={text.changeUser(firstName(user))}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {text.cancel}
          </Button>
          <Button busy={busy}>{text.save}</Button>
        </>
      }
    >
      {problem && <Notice tone="bad" title={problem} />}
      <Field
        label={text.name}
        autoComplete="off"
        height={44}
        maxLength={200}
        required
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <Field
        label={text.email}
        type="email"
        autoComplete="off"
        height={44}
        required
        value={email}
        onChange={(event) => setEmail(event.target.value)}
      />
      <SelectField
        label={text.role}
        value={roleId}
        onChange={setRoleId}
        height={44}
        options={roles.map((role) => ({ value: role.id, label: roleName(role) }))}
      />
    </Dialog>
  );
}

/** For someone who lost their phone and backup codes. */
function ResetStep({
  user,
  onClose,
  onReset,
}: {
  user: User;
  onClose: () => void;
  onReset: () => void;
}) {
  const text = useWords(words);
  const { busy, run, problem } = useTask();
  return (
    <DeleteDialog
      open
      busy={busy}
      onClose={onClose}
      onDelete={async () => {
        const reason = { text: text.reasonResetStep(user.name), action: text.resetStep };
        const path = `/users/${user.id}/second-step`;
        if (await run(() => api(path, { method: 'DELETE', reason }))) {
          onReset();
        }
      }}
      title={text.resetStepQuestion(user.name)}
      deleteLabel={text.resetStep}
    >
      {problem ?? text.resetStepText(firstName(user))}
    </DeleteDialog>
  );
}

function DeleteUser({
  user,
  onClose,
  onDeleted,
}: {
  user: User;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const text = useWords(words);
  const own = useWords(appWords);
  const { locale } = useLanguage();
  const { busy, run, problem } = useTask();
  const apps = useApi<{ id: string; name: string }[]>(`/users/${user.id}/apps`).data ?? [];
  const names = new Intl.ListFormat(locale).format(apps.map(({ name }) => `\u2068${name}\u2069`));
  return (
    <DeleteDialog
      open
      busy={busy}
      onClose={onClose}
      onDelete={async () => {
        const reason = { text: text.reasonDelete(user.name), action: text.delete };
        if (await run(() => api(`/users/${user.id}`, { method: 'DELETE', reason }))) {
          onDeleted();
        }
      }}
      title={text.deleteQuestion(user.name)}
      deleteLabel={text.deleteUser}
    >
      {problem ??
        [
          text.deleteUserText(firstName(user)),
          apps.length > 0 && own.appsStay(firstName(user), apps.length, names),
        ]
          .filter(Boolean)
          .join(' ')}
    </DeleteDialog>
  );
}
