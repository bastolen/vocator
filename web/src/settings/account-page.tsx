import { SignOutIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { api, useUser } from '@vocator/plugin-kit/screen';
import {
  Avatar,
  Button,
  Field,
  Form,
  LanguageChoice,
  ModeChoice,
  Notice,
  PasswordField,
  Section,
  Switch,
  toast,
  useWords,
} from '@vocator/ui-kit';

import { AddedSections } from '../plugin-parts.tsx';
import type { DotChoice } from '../show-dot.ts';
import { useLogOut } from '../use-log-out.ts';
import { useRoleName } from '../use-role-name.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { ConnectedApps } from './connected-apps.tsx';
import { EmailRequest, RequestDialog, useOwnRequest } from './email-request.tsx';
import { SettingsPage } from './settings-pages.tsx';

export function AccountPage({ dot, reload }: { dot: DotChoice; reload: () => void }) {
  const text = useWords(words);
  const user = useUser();
  const roleName = useRoleName();
  const logOut = useLogOut();
  return (
    <SettingsPage of="account">
      <div className="grid gap-x-24 gap-y-8 xl:grid-cols-[minmax(0,560px)_300px]">
        <div className="flex max-w-[560px] flex-col gap-8 [&>*+*]:border-t [&>*+*]:border-line [&>*+*]:pt-7">
          <DetailsForm reload={reload} />
          <PasswordForm />
          <ConnectedApps />
          <Section title={text.display} intro={text.displayIntro}>
            <LanguageChoice />
            <ModeChoice />
            <DotSwitch {...dot} reload={reload} />
          </Section>
          <AddedSections place="account.section" />
        </div>
        <aside className="flex flex-col items-center self-start rounded-float bg-surface-tint px-6 py-7 text-center max-xl:max-w-[560px] max-sm:order-first">
          <Avatar name={user.name} size={96} />
          <p className="mt-4 font-display text-[26px] leading-8 font-bold tracking-[-0.012em] rtl:tracking-normal">
            <bdi>{user.name}</bdi>
          </p>
          <p className="text-text-muted">{roleName({ ...user, name: user.role })}</p>
          <Button kind="second" icon={SignOutIcon} onClick={() => logOut()} className="mt-5">
            {text.logOut}
          </Button>
        </aside>
      </div>
    </SettingsPage>
  );
}

function DetailsForm({ reload }: { reload: () => void }) {
  const text = useWords(words);
  const user = useUser();
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const { busy, run, error, problem } = useTask();
  // Others ask for a new address, see `EmailRequest`.
  const mayChangeEmail = user.may('users.edit');
  const ownRequest = useOwnRequest();
  const [asking, setAsking] = useState(false);

  async function save() {
    const reason = { text: text.reasonEmail, action: text.save };
    const json = mayChangeEmail ? { name, email } : { name };
    const change = () => api('/account', { method: 'PUT', json, reason });
    if (!(await run(change))) {
      return;
    }
    reload();
    toast({ title: text.saved });
  }

  return (
    <div>
      <Form
        className="max-w-none"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <Field
          label={text.name}
          autoComplete="name"
          height={44}
          maxLength={200}
          required
          value={name}
          error={error?.code !== 'email-taken' ? problem : undefined}
          onChange={(event) => setName(event.target.value)}
        />
        <Field
          label={text.email}
          type="email"
          autoComplete="email"
          height={44}
          hint={mayChangeEmail ? text.emailHint : text.emailHintRequest}
          required
          readOnly={!mayChangeEmail}
          value={mayChangeEmail ? email : user.email}
          error={error?.code === 'email-taken' ? problem : undefined}
          onChange={(event) => setEmail(event.target.value)}
        />
        <EmailRequest own={ownRequest} onAsk={() => setAsking(true)} />
        <Button busy={busy}>{text.save}</Button>
      </Form>
      {asking && (
        <RequestDialog
          onClose={() => setAsking(false)}
          onSent={() => {
            setAsking(false);
            ownRequest.reload();
          }}
        />
      )}
    </div>
  );
}

function DotSwitch({ showDot, dotForEveryone, reload }: DotChoice & { reload: () => void }) {
  const text = useWords(words);
  const [on, setOn] = useState(showDot);
  const { run, problem } = useTask();

  async function change(next: boolean) {
    setOn(next);
    if (await run(() => api('/account/dot', { method: 'PUT', json: { showDot: next } }))) {
      reload();
    } else {
      setOn(!next);
    }
  }

  return (
    <>
      <Switch
        label={text.showDot}
        hint={dotForEveryone ? text.showDotHint : text.showDotOff}
        on={dotForEveryone && on}
        disabled={!dotForEveryone}
        onChange={(next) => void change(next)}
      />
      {problem && <Notice tone="bad" title={problem} />}
    </>
  );
}

function PasswordForm() {
  const text = useWords(words);
  const user = useUser();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const { busy, run, error, problem } = useTask();
  const aboutNew = error?.code?.startsWith('PASSWORD_TOO');

  async function save() {
    const json = { currentPassword: current, newPassword: next, revokeOtherSessions: true };
    if (!(await run(() => api('/auth/change-password', { json })))) {
      return;
    }
    setCurrent('');
    setNext('');
    toast({ title: text.passwordChanged });
  }

  return (
    <Section title={text.password} intro={text.passwordIntro}>
      <Form
        className="max-w-none"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <input type="hidden" autoComplete="username" value={user.email} />
        <PasswordField
          label={text.currentPassword}
          autoComplete="current-password"
          height={44}
          required
          value={current}
          error={aboutNew ? undefined : problem}
          onChange={(event) => setCurrent(event.target.value)}
        />
        <PasswordField
          label={text.newPassword}
          autoComplete="new-password"
          height={44}
          minLength={12}
          maxLength={128}
          required
          value={next}
          error={aboutNew ? problem : undefined}
          onChange={(event) => setNext(event.target.value)}
        />
        <Button kind="second" busy={busy}>
          {text.changePassword}
        </Button>
      </Form>
    </Section>
  );
}
