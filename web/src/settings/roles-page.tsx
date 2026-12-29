import {
  DotsThreeIcon,
  KeyIcon,
  PencilSimpleIcon,
  PlusIcon,
  TrashIcon,
} from '@phosphor-icons/react';
import { useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';

import { api, useApi } from '@vocator/plugin-kit/screen';
import {
  Accordion,
  Avatar,
  Button,
  Checkbox,
  Content,
  cx,
  DeleteDialog,
  Dialog,
  Field,
  IconButton,
  Menu,
  Notice,
  Page,
  QuickChoice,
  SaveBar,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { sure } from '../sure.ts';
import { usePhone } from '../use-phone.ts';
import { useRoleName } from '../use-role-name.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { SettingsPage } from './settings-pages.tsx';

type Reach = 'own' | 'role' | 'all';
type Permissions = Record<string, Reach>;

export interface Role {
  id: string;
  name: string;
  description: string;
  admin: boolean;
  permissions: Permissions;
  /** The names of who has it. */
  people: string[];
}

interface Permission {
  key: string;
  title: string;
  titles: Record<string, string>;
  description: string;
  descriptions: Record<string, string>;
  owned: boolean;
  /** Another permission that a role gets with this one. */
  needs?: string;
  /** For an app: whether this person may give it. */
  mayGive?: boolean;
  /** The plugin that added it to a category of Vocator. */
  plugin?: { title: string; titles: Record<string, string> };
}

export interface Group {
  id: string;
  title: string;
  titles: Record<string, string>;
  plugin: boolean;
  permissions: Permission[];
}

interface Answer {
  roles: Role[];
  groups: Group[];
}

/** The list of roles on its own, for a phone. */
export function RolesPage() {
  const answer = useApi<Answer>('/roles');
  return (
    <SettingsPage of="users" actions={<NewRole />}>
      <Content {...answer}>{({ roles }) => <RoleList roles={roles} />}</Content>
    </SettingsPage>
  );
}

/** One role. On a wide screen, the list of roles stands next to it. */
export function RolePage() {
  const text = useWords(words);
  const phone = usePhone();
  const { id } = useParams();
  const answer = useApi<Answer>('/roles');
  const roleName = useRoleName();
  // Kept per role, so looking at another one does not throw a change away.
  const [drafts, setDrafts] = useState<Record<string, Permissions | undefined>>({});

  const roles = answer.data?.roles;
  const role = roles?.find((role) => role.id === id) ?? (id ? undefined : roles?.[0]);
  // A role that was made a moment ago is not in the list yet.
  const { state } = useLocation();
  if (roles && !role && state !== 'new') {
    return <Page title={text.noPage} back="/settings/users/roles" />;
  }

  const detail = role && (
    <RoleDetail
      key={role.id}
      role={role}
      groups={sure(answer.data).groups}
      draft={drafts[role.id]}
      onDraft={(draft) => setDrafts({ ...drafts, [role.id]: draft })}
      reload={answer.reload}
    />
  );
  if (phone && id) {
    return (
      <Page title={role ? roleName(role) : text.roles} back="/settings/users/roles">
        <Content {...answer}>{() => detail}</Content>
      </Page>
    );
  }
  return (
    <SettingsPage of="users" intro={text.rolesIntro} actions={<NewRole onMade={answer.reload} />}>
      <Content {...answer}>
        {({ roles }) => (
          <div className="grid gap-x-10 gap-y-8 xl:grid-cols-[270px_minmax(0,1fr)]">
            <RoleList roles={roles} selected={role?.id} />
            {detail}
          </div>
        )}
      </Content>
    </SettingsPage>
  );
}

function RoleList({ roles, selected }: { roles: Role[]; selected?: string }) {
  const text = useWords(words);
  const { number } = useLanguage();
  const roleName = useRoleName();
  return (
    <nav aria-label={text.roles}>
      <ul className="flex flex-col gap-1">
        {roles.map((role) => (
          <li key={role.id}>
            <Link
              to={`/settings/users/roles/${role.id}`}
              aria-current={role.id === selected ? 'page' : undefined}
              className={cx(
                'block rounded-[10px] px-4 py-[13px] text-text no-underline',
                role.id === selected ? 'bg-surface-strong' : 'hover:bg-surface-tint',
              )}
            >
              <span className="flex items-center justify-between gap-3">
                <b className="text-base font-semibold">
                  <bdi>{roleName(role)}</bdi>
                </b>
                <span className="shrink-0 text-small text-text-muted">
                  {text.peopleCount(role.people.length, number(role.people.length))}
                </span>
              </span>
              <span className="mt-0.5 block text-text-muted">
                <bdi>{role.admin ? text.administratorText : role.description}</bdi>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function RoleDetail({
  role,
  groups,
  draft,
  onDraft,
  reload,
}: {
  role: Role;
  groups: Group[];
  draft: Permissions | undefined;
  onDraft: (draft: Permissions | undefined) => void;
  reload: () => void;
}) {
  const text = useWords(words);
  const roleName = useRoleName();
  const navigate = useNavigate();
  const [open, setOpen] = useState<'change' | 'delete'>();
  const saving = useTask();
  const deleting = useTask();
  const permissions = draft ?? role.permissions;
  const name = roleName(role);

  async function save() {
    const { id, name, description } = role;
    const json = { name, description, permissions };
    const reason = { text: text.reasonPermissions(name), action: text.saveRole };
    if (!(await saving.run(() => api(`/roles/${id}`, { method: 'PUT', json, reason })))) {
      return;
    }
    onDraft(undefined);
    reload();
    toast({ title: text.saved });
  }

  async function remove() {
    const reason = { text: text.reasonDelete(role.name), action: text.delete };
    const work = () => api(`/roles/${role.id}`, { method: 'DELETE', reason });
    if (!(await deleting.run(work))) {
      return;
    }
    toast({ title: text.deleted(role.name) });
    void navigate('/settings/users/roles');
    reload();
  }

  return (
    <section className="flex min-w-0 flex-col gap-3.5">
      <header className="flex min-h-[38px] flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 className="text-subheading font-semibold">{text.whatMay(name)}</h2>
        <div className="flex items-center justify-between gap-2.5 max-sm:w-full">
          <People names={role.people} />
          {!role.admin && (
            <Menu
              align="end"
              trigger={(open) => (
                <IconButton {...open} icon={DotsThreeIcon} label={text.moreFor(name)} />
              )}
              items={[
                {
                  label: text.changeName,
                  icon: PencilSimpleIcon,
                  onSelect: () => setOpen('change'),
                },
                'divider',
                {
                  label: text.delete,
                  icon: TrashIcon,
                  danger: true,
                  onSelect: () => setOpen('delete'),
                },
              ]}
            />
          )}
        </div>
      </header>
      {saving.problem && <Notice tone="bad" title={saving.problem} />}
      {role.admin ? (
        <p className="rounded-card px-6 py-5 shadow-[0_0_0_1px_var(--color-line)]">
          {text.administratorAll}
        </p>
      ) : (
        <PermissionParts
          groups={groups}
          permissions={permissions}
          onChange={(key, reach) => {
            const next = withChoice(permissions, groups, key, reach);
            onDraft(isSame(next, role.permissions) ? undefined : next);
          }}
        />
      )}
      <p className="mt-1 flex items-center gap-3 rounded-card bg-surface-tint px-[18px] py-[15px]">
        <KeyIcon aria-hidden size={20} weight="bold" className="shrink-0 text-link" />
        {text.onlyAdministrators}
      </p>
      <SaveBar
        changed={Boolean(draft)}
        busy={saving.busy}
        onSave={save}
        onUndo={() => onDraft(undefined)}
      />
      {open === 'change' && (
        <RoleDialog
          role={role}
          onClose={() => setOpen(undefined)}
          onSaved={() => {
            setOpen(undefined);
            reload();
            toast({ title: text.saved });
          }}
        />
      )}
      {open === 'delete' && (
        <DeleteDialog
          open
          busy={deleting.busy}
          onClose={() => setOpen(undefined)}
          onDelete={remove}
          title={text.deleteQuestion(role.name)}
          deleteLabel={text.deleteRole}
        >
          {deleting.problem ?? text.deleteRoleText}
        </DeleteDialog>
      )}
    </section>
  );
}

/** From the least to the most. */
const reachOrder: Reach[] = ['own', 'role', 'all'];

/** Keeps permissions together: nobody can edit or delete more than they view. */
function withChoice(
  permissions: Permissions,
  groups: Group[],
  key: string,
  reach: Reach | undefined,
): Permissions {
  const all = groups.flatMap((group) => group.permissions);
  let next = { ...permissions };
  const isLess = (one: Reach | undefined, other: Reach) =>
    !one || reachOrder.indexOf(one) < reachOrder.indexOf(other);
  if (reach) {
    next[key] = reach;
  } else {
    delete next[key];
  }
  const needs = all.find((permission) => permission.key === key)?.needs;
  const needed = all.find((permission) => permission.key === needs);
  if (reach && needed) {
    const least = needed.owned ? reach : 'all';
    // What it needs can need something too.
    if (isLess(next[needed.key], least)) {
      next = withChoice(next, groups, needed.key, least);
    }
  }
  for (const other of all) {
    const now = next[other.key];
    if (other.needs !== key || !now || !isLess(reach, now)) {
      continue;
    }
    next = withChoice(next, groups, other.key, reach && other.owned ? reach : undefined);
  }
  return next;
}

const isSame = (one: Permissions, other: Permissions) =>
  Object.keys(one).length === Object.keys(other).length &&
  Object.entries(one).every(([key, reach]) => other[key] === reach);

function People({ names }: { names: string[] }) {
  const text = useWords(words);
  const { locale } = useLanguage();
  if (!names.length) {
    return <span className="text-text-muted">{text.nobodyYet}</span>;
  }
  const shown = names.slice(0, 3).map((name) => sure(name.split(' ')[0]));
  const rest = names.length - shown.length;
  if (rest) {
    shown.push(text.others(rest));
  }
  return (
    <span className="flex items-center gap-[5px]">
      {names.slice(0, 3).map((name, index) => (
        // eslint-disable-next-line react/no-array-index-key -- The same one can be there twice, and it has no state.
        <Avatar key={index} name={name} size={28} />
      ))}
      <span className="ms-1 text-text-muted">
        <bdi>{new Intl.ListFormat(locale).format(shown)}</bdi>
      </span>
    </span>
  );
}

interface PermissionsProps {
  groups: Group[];
  permissions: Permissions;
  onChange: (key: string, reach: Reach | undefined) => void;
  /** Says why someone cannot give a permission, when there are some like that. */
  lockedText?: string;
  /** What else to choose below the permissions of a category, by its ID. */
  more?: Record<string, { summary: string; content: ReactNode } | undefined>;
}

/** A part of the screen for each category, with a choice for each permission. */
export function PermissionParts({
  groups,
  permissions,
  onChange,
  lockedText,
  more = {},
}: PermissionsProps) {
  const text = useWords(words);
  const { language, locale } = useLanguage();

  function nameOf({ title, titles, plugin }: Permission) {
    const name = titles[language] ?? title;
    return plugin ? text.fromPlugin(name, plugin.titles[language] ?? plugin.title) : name;
  }

  function summary(all: Permission[]) {
    const given = all.flatMap((permission) => {
      const reach = permissions[permission.key];
      if (!reach) {
        return [];
      }
      const name = nameOf(permission);
      return reach === 'all' ? name : `${name} (${text.limit[reach]})`;
    });
    if (!given.length) {
      return text.noAccess;
    }
    return new Intl.ListFormat(locale, { type: 'unit' }).format(given);
  }

  return (
    <Accordion
      items={groups.map((group) => {
        const title = group.titles[language] ?? group.title;
        const extra = more[group.id];
        return {
          id: group.id,
          title: (
            <>
              <bdi>{title}</bdi> {group.plugin && <PluginMark />}
            </>
          ),
          summary: (
            <>
              <bdi>{summary(group.permissions)}</bdi>
              {extra && (
                <>
                  {' · '}
                  <bdi>{extra.summary}</bdi>
                </>
              )}
            </>
          ),
          children: (
            <div role="group" aria-label={title} className="flex flex-col gap-1">
              {group.permissions.map((permission) => {
                const { key, owned, needs } = permission;
                const reach = permissions[key];
                const name = nameOf(permission);
                const locked = permission.mayGive === false;
                const about = permission.descriptions[language] ?? permission.description;
                return (
                  <div key={key} className="flex flex-wrap items-start justify-between gap-x-4">
                    <Checkbox
                      label={name}
                      hint={locked ? `${about} ${lockedText}` : about}
                      disabled={locked}
                      checked={Boolean(reach)}
                      onChange={({ target }) => {
                        // Starts with the same people as someone already views.
                        const first = (owned && needs && permissions[needs]) || 'all';
                        onChange(key, target.checked ? first : undefined);
                      }}
                    />
                    {owned && reach && (
                      <span className="max-sm:ps-7">
                        <ReachChoice
                          label={`${title}, ${name}`}
                          value={reach}
                          onChange={(reach) => onChange(key, reach)}
                        />
                      </span>
                    )}
                  </div>
                );
              })}
              {extra?.content}
            </div>
          ),
        };
      })}
    />
  );
}

function PluginMark() {
  const text = useWords(words);
  return <span className="text-small font-normal text-text-muted">{text.plugin}</span>;
}

/** With whose work, for a permission about items that belong to someone. */
function ReachChoice({
  label,
  value,
  onChange,
}: {
  label: string;
  value: Reach;
  onChange: (reach: Reach) => void;
}) {
  const text = useWords(words);
  return (
    <QuickChoice
      label={label}
      caret="down"
      value={value}
      onChange={onChange}
      options={reachOrder.toReversed().map((reach) => ({
        value: reach,
        label: text.reach[reach],
        before: <Dots reach={reach} />,
      }))}
    />
  );
}

/** Nine people, with the ones whose work it is about filled in. */
function Dots({ reach }: { reach: Reach }) {
  const isOn = (index: number) =>
    reach === 'all' ||
    (reach === 'role' && index > 2 && index < 6) ||
    (reach === 'own' && index === 4);
  return (
    <svg aria-hidden width="22" height="22" className="shrink-0">
      {Array.from({ length: 9 }, (_, index) => (
        <circle
          key={index}
          cx={4 + (index % 3) * 7}
          cy={4 + Math.floor(index / 3) * 7}
          r={isOn(index) ? 2.9 : 1.5}
          className={isOn(index) ? 'fill-link' : 'fill-edge'}
        />
      ))}
    </svg>
  );
}

function NewRole({ onMade }: { onMade?: () => void }) {
  const text = useWords(words);
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button icon={PlusIcon} onClick={() => setOpen(true)}>
        {text.newRole}
      </Button>
      {open && (
        <RoleDialog
          onClose={() => setOpen(false)}
          onSaved={(id) => {
            setOpen(false);
            onMade?.();
            void navigate(`/settings/users/roles/${id}`, { state: 'new' });
          }}
        />
      )}
    </>
  );
}

function RoleDialog({
  role,
  onClose,
  onSaved,
}: {
  role?: Role;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const text = useWords(words);
  const [name, setName] = useState(role?.name ?? '');
  const [description, setDescription] = useState(role?.description ?? '');
  const { busy, run, error, problem } = useTask();

  async function save() {
    let id = '';
    const json = { name, description, permissions: role?.permissions ?? {} };
    const reason = {
      text: role ? text.reasonChange(role.name) : text.reasonNewRole,
      action: role ? text.save : text.makeRole,
    };
    const work = async () => {
      const path = role ? `/roles/${role.id}` : '/roles';
      const saved = await api<{ id: string }>(path, {
        method: role ? 'PUT' : 'POST',
        json,
        reason,
      });
      id = saved.id;
    };
    if (await run(work)) {
      onSaved(id);
    }
  }

  return (
    <Dialog
      large
      open
      onClose={onClose}
      onSubmit={save}
      title={role ? text.changeUser(role.name) : text.newRole}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {text.cancel}
          </Button>
          <Button busy={busy}>{role ? text.save : text.makeRole}</Button>
        </>
      }
    >
      <Field
        label={text.name}
        autoComplete="off"
        height={44}
        maxLength={100}
        autoFocus
        required
        value={name}
        error={error ? problem : undefined}
        onChange={(event) => setName(event.target.value)}
      />
      <Field
        label={text.description}
        hint={text.descriptionHint}
        autoComplete="off"
        height={44}
        maxLength={200}
        value={description}
        onChange={(event) => setDescription(event.target.value)}
      />
    </Dialog>
  );
}
