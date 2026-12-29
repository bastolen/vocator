import { LinkSimpleIcon, UserPlusIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  Field,
  Notice,
  Person,
  SelectField,
  Status,
  toast,
  useWords,
} from '@vocator/ui-kit';

import { usePassOn, type NewLink } from '../settings/pass-on.tsx';
import type { GivenRole, User } from '../settings/users-page.tsx';
import { useRoleName } from '../use-role-name.ts';
import { useQuickTask, useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { SetupButtons, setupForm, SetupLayout, SkipButton } from './layout.tsx';

/** What the server calls the ready-made role, which it makes with the first invitation. */
const marketing = 'marketing';

/** Invites people, in the same way as the page Users in the settings. */
export function ColleaguesStep({ canEmail, onDone }: { canEmail: boolean; onDone: () => void }) {
  const text = useWords(words);
  const me = useUser();
  const users = useApi<User[]>('/users');
  const roles = useApi<GivenRole[]>('/users/roles');
  const roleName = useRoleName();
  const { passOn, dialog } = usePassOn();
  const quickly = useQuickTask();

  const copyLink = (user: User) =>
    quickly(async () => {
      const reason = { text: text.reasonLink(user.name), action: text.copyLink };
      const { link } = await api<NewLink>(`/users/${user.id}/link`, {
        json: { send: false },
        reason,
      });
      await passOn(link);
    });

  return (
    <SetupLayout title={text.setupStep.colleagues} intro={text.colleaguesText}>
      <div className={setupForm}>
        <Content {...users} kind="form">
          {(all) => {
            const colleagues = all.filter(({ id }) => id !== me.id);
            return (
              <div className="flex flex-col gap-6">
                {colleagues.length > 0 && (
                  <ul
                    aria-label={text.setupStep.colleagues}
                    className="flex flex-col divide-y divide-line"
                  >
                    {colleagues.map((user) => (
                      <li key={user.id} className="flex items-center gap-4 py-3">
                        <div className="min-w-0 grow">
                          <Person
                            name={user.name}
                            detail={`${user.email}, ${roleName({ ...user, name: user.role })}`}
                          />
                        </div>
                        <div className="flex shrink-0 flex-col items-end">
                          <Status tone={!user.active ? 'quiet' : user.invited ? 'wait' : 'good'}>
                            {!user.active
                              ? text.switchedOff
                              : user.invited
                                ? text.invited
                                : text.canLogIn}
                          </Status>
                          {user.active && user.invited && (
                            <button
                              type="button"
                              aria-label={text.copyLinkFor(user.name)}
                              onClick={() => copyLink(user)}
                              className="min-h-6 rounded-tag text-small font-semibold text-link hover:underline"
                            >
                              {text.copyLink}
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                <Content {...roles} kind="form">
                  {(given) => (
                    <Invite
                      roles={given}
                      canEmail={canEmail}
                      onInvited={async ({ link, emailed }, email) => {
                        users.reload();
                        roles.reload();
                        if (emailed) {
                          return void toast({ title: text.invitationSentTo(email) });
                        }
                        if (canEmail) {
                          toast({ kind: 'wait', title: text.couldNotEmail });
                        }
                        await passOn(link);
                      }}
                    />
                  )}
                </Content>
                <SetupButtons>
                  {colleagues.length > 0 ? (
                    <Button size="large" onClick={onDone}>
                      {text.continue}
                    </Button>
                  ) : (
                    <SkipButton />
                  )}
                </SetupButtons>
              </div>
            );
          }}
        </Content>
      </div>
      {dialog}
    </SetupLayout>
  );
}

function Invite({
  roles,
  canEmail,
  onInvited,
}: {
  roles: GivenRole[];
  canEmail: boolean;
  onInvited: (made: NewLink, email: string) => Promise<void>;
}) {
  const text = useWords(words);
  const roleName = useRoleName();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [chosen, setChosen] = useState<string>();
  const { busy, run, problem, clear } = useTask();

  // A new Vocator only has the administrator, who may do everything.
  const hasMarketing = roles.some(({ name }) => name.toLowerCase() === marketing);
  const choices = [
    ...(hasMarketing
      ? []
      : [{ id: marketing, name: 'Marketing', description: text.marketingRole, admin: false }]),
    ...roles.toSorted((one, other) => Number(one.admin) - Number(other.admin)),
  ];
  const role = choices.find(({ id }) => id === chosen) ?? choices[0];
  const action = canEmail ? text.sendInvitation : text.copyLink;

  const invite = async () => {
    const json = {
      ...{ name, email, roleId: role?.id, send: canEmail },
      ...(role?.id === marketing && { roleDescription: role.description }),
    };
    const reason = { text: text.reasonInvite(email), action };
    const made = await api<NewLink>('/users', { json, reason });
    setName('');
    setEmail('');
    setChosen(undefined);
    await onInvited(made, email);
  };

  return (
    <form
      className="flex flex-col gap-5 rounded-card bg-surface-tint p-5"
      onSubmit={(event) => {
        event.preventDefault();
        void run(invite);
      }}
    >
      {problem && <Notice tone="bad" title={problem} />}
      <Field
        label={text.name}
        autoComplete="off"
        maxLength={200}
        required
        value={name}
        onChange={({ target }) => {
          clear();
          setName(target.value);
        }}
      />
      <Field
        label={text.email}
        type="email"
        autoComplete="off"
        required
        value={email}
        onChange={({ target }) => {
          clear();
          setEmail(target.value);
        }}
      />
      <SelectField
        label={text.role}
        hint={role?.admin ? text.administratorText : role?.description}
        value={role?.id ?? ''}
        options={choices.map((role) => ({ value: role.id, label: roleName(role) }))}
        onChange={setChosen}
      />
      {!canEmail && <p className="text-small text-text-muted">{text.inviteNoteNoEmail}</p>}
      <Button
        kind="second"
        icon={canEmail ? UserPlusIcon : LinkSimpleIcon}
        busy={busy}
        className="self-start"
      >
        {action}
      </Button>
    </form>
  );
}
