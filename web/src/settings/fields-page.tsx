import {
  ArrowDownIcon,
  ArrowUpIcon,
  DotsThreeIcon,
  FolderPlusIcon,
  FolderSimpleIcon,
  PencilSimpleIcon,
  PlusIcon,
  TrashIcon,
} from '@phosphor-icons/react';
import { useId, useState, type ReactNode } from 'react';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  cx,
  DeleteDialog,
  Dialog,
  Field,
  IconButton,
  Label,
  List,
  ListItem,
  Menu,
  Section,
  Stack,
  toast,
  useLanguage,
  useWords,
  type MenuItem,
} from '@vocator/ui-kit';

import type { FieldGroup } from '../../../server/src/contact-field-groups.ts';
import { CampaignUses } from '../campaigns/uses.tsx';
import { DragHandle, DragShown } from '../drag.tsx';
import { FieldForm, GroupChoice } from '../fields/field-form.tsx';
import {
  fillGroups,
  isStandard,
  standardFields,
  useGroupTitle,
  useStandardTitle,
} from '../fields/groups.ts';
import { moveField, placeOf, stepField, stepGroup } from '../fields/layout.ts';
import { useFields, type ContactField, type DeletedField } from '../fields/use-fields.ts';
import { fieldWords } from '../fields/words.ts';
import { useFieldTypes } from '../plugin-parts.tsx';
import { sure } from '../sure.ts';
import { useQuickTask, useTask } from '../use-task.ts';
import { useWhen } from '../when.ts';
import { words } from '../words.ts';
import { SettingsPage } from './settings-pages.tsx';
import { useLayoutDrag, type Moved } from './use-layout-drag.ts';

/** Where a field is used. What this person may not see is only in `total`. */
interface Use {
  contacts: number;
  emails: { id: string; name: string }[];
  patterns: { id: string; name: string }[];
  forms: { id: string; name: string }[];
  segments: { id: string; name: string }[];
  /** How many duplicate rules. */
  rules: number;
  total: number;
}

/** Isolated, so a title in another direction does not turn the sentence around it. */
const isolate = (title: string) => `\u2068${title}\u2069`;

type Open =
  | { kind: 'edit' | 'delete' | 'erase'; id: string }
  | { kind: 'move'; name: string }
  | { kind: 'rename' | 'delete-group'; id: string }
  | { kind: 'new' | 'new-group' };

/** The fields of contacts in their groups, which someone can put in another order. */
export function FieldsPage() {
  const text = useWords(fieldWords);
  const { may } = useUser();
  const { number } = useLanguage();
  const answer = useFields();
  const [open, setOpen] = useState<Open>();
  /** Another order than the saved one: while someone moves something, and until the server has it. */
  const [other, setOther] = useState<{ of: unknown; groups: FieldGroup[] }>();
  const [said, setSaid] = useState('');
  const quickly = useQuickTask();
  const groupTitle = useGroupTitle();
  const standardTitle = useStandardTitle();
  const close = () => setOpen(undefined);
  const { reload, data } = answer;
  const all = data?.fields ?? [];
  const groups = other && other.of === data ? other.groups : (data?.groups ?? []);
  const mayEdit = may('fields.edit');

  const titleOf = (name: string) =>
    isStandard(name) ? standardTitle(name) : (all.find((one) => one.name === name)?.title ?? name);

  function describe(what: Moved, groups: FieldGroup[]) {
    if (what.group !== undefined) {
      const place = groups.findIndex(({ id }) => id === what.group);
      return text.groupMoved(isolate(groupTitle(sure(groups[place]))), number(place + 1));
    }
    const { group, index } = placeOf(groups, what.field);
    const title = isolate(titleOf(what.field));
    return text.moved(title, number(index + 1), isolate(groupTitle(sure(groups[group]))));
  }

  async function save(next: FieldGroup[], what: Moved) {
    const short = (groups: FieldGroup[]) =>
      JSON.stringify(groups.map(({ id, fields }) => [id, fields]));
    if (!data || short(next) === short(data.groups)) {
      return setOther(undefined);
    }
    setOther({ of: data, groups: next });
    let isSaved = false;
    await quickly(async () => {
      const json = { groups: next.map(({ id, fields }) => ({ id, fields })) };
      await api('/contact-fields/layout', { method: 'PUT', json });
      isSaved = true;
      toast({ title: describe(what, next) });
    });
    if (!isSaved) {
      setOther(undefined);
    }
    reload();
  }

  const { list, shown, handle, isPicked } = useLayoutDrag({
    groups,
    onPreview: (groups) => setOther(groups && { of: data, groups }),
    onSave: (groups, what) => void save(groups, what),
    onPicked: (state, what, groups) => {
      const title = isolate(
        what.field !== undefined
          ? titleOf(what.field)
          : groupTitle(sure(groups.find(({ id }) => id === what.group))),
      );
      setSaid(
        state === 'moved'
          ? describe(what, groups)
          : state === 'picked'
            ? text.picked(title)
            : text.putBack(title),
      );
    },
  });

  const field =
    open?.kind === 'edit' || open?.kind === 'delete'
      ? all.find(({ id }) => id === open.id)
      : undefined;
  const gone = open?.kind === 'erase' && data?.deleted.find(({ id }) => id === open.id);
  const group =
    open?.kind === 'rename' || open?.kind === 'delete-group'
      ? data?.groups.find(({ id }) => id === open.id)
      : undefined;

  const line = (what: Moved, title: string, isFirst: boolean, isLast: boolean) => ({
    handle: mayEdit && (
      <DragHandle
        {...handle(what, title)}
        label={text.move(isolate(title))}
        isPicked={isPicked(what)}
      />
    ),
    isHeld:
      shown !== undefined && shown.what.field === what.field && shown.what.group === what.group,
    moves: mayEdit
      ? (
          [
            [text.moveUp, ArrowUpIcon, isFirst, -1],
            [text.moveDown, ArrowDownIcon, isLast, 1],
          ] as const
        ).map(([label, icon, disabled, step]) => ({
          ...{ label, icon, disabled },
          onSelect: () =>
            void save(
              what.field !== undefined
                ? stepField(groups, what.field, step)
                : stepGroup(groups, what.group, step),
              what,
            ),
        }))
      : [],
  });

  return (
    <SettingsPage
      of="contacts"
      intro={text.intro}
      actions={
        mayEdit && (
          <>
            <Button
              kind="second"
              icon={FolderPlusIcon}
              onClick={() => setOpen({ kind: 'new-group' })}
            >
              {text.newGroup}
            </Button>
            <Button icon={PlusIcon} onClick={() => setOpen({ kind: 'new' })}>
              {text.newField}
            </Button>
          </>
        )
      }
    >
      <Content {...answer}>
        {({ fields, deleted, daysToRestore }) => (
          <Stack gap="large">
            <div ref={list} className="flex flex-col gap-6">
              {fillGroups(groups, fields).map((group, place) => (
                <GroupBox
                  key={group.id}
                  group={group}
                  title={groupTitle(group)}
                  {...line(
                    { group: group.id },
                    groupTitle(group),
                    !place,
                    place === groups.length - 1,
                  )}
                  isOnly={groups.length === 1}
                  onOpen={(kind) => setOpen({ kind, id: group.id })}
                >
                  {group.fields.map(({ name, custom }, index) => (
                    <FieldLine
                      key={name}
                      name={name}
                      title={titleOf(name)}
                      field={custom}
                      {...line(
                        { field: name },
                        titleOf(name),
                        !place && !index,
                        place === groups.length - 1 && index === group.fields.length - 1,
                      )}
                      onMove={groups.length > 1 ? () => setOpen({ kind: 'move', name }) : undefined}
                      onOpen={(kind) => custom && setOpen({ kind, id: custom.id })}
                    />
                  ))}
                </GroupBox>
              ))}
            </div>
            {deleted.length > 0 && (
              <Section title={text.deleted}>
                <p className="text-text-muted">{text.deletedIntro(number(daysToRestore))}</p>
                <List>
                  {deleted.map((field) => (
                    <DeletedLine
                      key={field.id}
                      field={field}
                      reload={reload}
                      onErase={() => setOpen({ kind: 'erase', id: field.id })}
                    />
                  ))}
                </List>
              </Section>
            )}
          </Stack>
        )}
      </Content>
      <p role="status" className="sr-only">
        {said}
      </p>
      <DragShown shown={shown} />
      {(open?.kind === 'new' || (open?.kind === 'edit' && field)) && (
        <FieldForm
          field={field}
          groups={sure(data).groups}
          onClose={close}
          onSaved={() => {
            close();
            reload();
          }}
        />
      )}
      {(open?.kind === 'new-group' || (open?.kind === 'rename' && group)) && (
        <GroupForm group={group} groups={sure(data).groups} onClose={close} reload={reload} />
      )}
      {open?.kind === 'delete-group' && group && (
        <DeleteGroup
          group={group}
          first={sure(sure(data).groups.find((one) => one !== group))}
          onClose={close}
          reload={reload}
        />
      )}
      {open?.kind === 'move' && (
        <MoveToGroup
          title={titleOf(open.name)}
          groups={groups}
          now={sure(groups[placeOf(groups, open.name).group]).id}
          onClose={close}
          onMove={(id) => {
            const { fields } = sure(groups.find((group) => group.id === id));
            void save(moveField(groups, open.name, id, fields.length), { field: open.name });
          }}
        />
      )}
      {open?.kind === 'delete' && field && (
        <DeleteField
          field={field}
          days={sure(data).daysToRestore}
          onClose={close}
          reload={reload}
        />
      )}
      {gone && <EraseField field={gone} onClose={close} reload={reload} />}
    </SettingsPage>
  );
}

interface LineProps {
  handle: ReactNode;
  /** Someone is dragging it. */
  isHeld: boolean;
  moves: MenuItem[];
}

function GroupBox({
  group,
  title,
  isOnly,
  handle,
  isHeld,
  moves,
  onOpen,
  children,
}: LineProps & {
  group: { id: string; fields: unknown[] };
  title: string;
  isOnly: boolean;
  onOpen: (kind: 'rename' | 'delete-group') => void;
  children: ReactNode;
}) {
  const text = useWords(fieldWords);
  const own = useWords(words);
  const { number } = useLanguage();
  const id = useId();
  const items: MenuItem[] = [
    { label: text.renameGroup, icon: PencilSimpleIcon, onSelect: () => onOpen('rename') },
    ...moves,
    {
      ...{ label: text.deleteGroup, icon: TrashIcon, danger: true, disabled: isOnly },
      onSelect: () => onOpen('delete-group'),
    },
  ];
  return (
    <section
      data-group={group.id}
      aria-labelledby={id}
      className={cx(
        'overflow-hidden rounded-card shadow-[0_0_0_1px_var(--color-line)] forced-colors:border',
        isHeld && 'opacity-40',
      )}
    >
      <header className="flex min-h-14 items-center gap-1 border-b border-line bg-surface-strong px-4">
        {handle}
        <h2 id={id} className="min-w-0 grow text-base font-semibold wrap-anywhere">
          <bdi>{title}</bdi>{' '}
          <span className="ms-1 font-normal text-text-muted">{number(group.fields.length)}</span>
        </h2>
        {moves.length > 0 && (
          <Menu
            align="end"
            items={items}
            trigger={(open) => (
              <IconButton {...open} icon={DotsThreeIcon} label={own.moreFor(isolate(title))} />
            )}
          />
        )}
      </header>
      <div data-inside className="px-4">
        {group.fields.length ? (
          <List>{children}</List>
        ) : (
          <p className="py-5 text-text-muted">{text.emptyGroup}</p>
        )}
      </div>
    </section>
  );
}

/** One field in the list, with its marks and its menu. */
function FieldLine({
  name,
  title,
  field,
  handle,
  isHeld,
  moves,
  onMove,
  onOpen,
}: LineProps & {
  name: string;
  title: string;
  /** Not for a field that every contact has. */
  field?: ContactField;
  /** Without it there is no other group. */
  onMove?: () => void;
  onOpen: (kind: 'edit' | 'delete') => void;
}) {
  const text = useWords(fieldWords);
  const own = useWords(words);
  const { may } = useUser();
  const ofPlugin = useFieldTypes().find(({ id }) => id === field?.pluginType);
  const marks = [
    !field && text.standard,
    field?.pluginTitle && text.from(field.pluginTitle),
    field?.required && text.required,
    field?.isUnique && text.unique,
    field?.sensitive && text.sensitive,
  ].filter((mark) => typeof mark === 'string');
  const mayEdit = may('fields.edit');
  const items: MenuItem[] = [
    ...(mayEdit && field
      ? [{ label: text.edit, icon: PencilSimpleIcon, onSelect: () => onOpen('edit') }]
      : []),
    ...moves,
    ...(mayEdit && onMove
      ? [{ label: `${text.moveToGroup}…`, icon: FolderSimpleIcon, onSelect: onMove }]
      : []),
    ...(may('fields.delete') && field
      ? [
          {
            ...{ label: text.delete, icon: TrashIcon, danger: true },
            onSelect: () => onOpen('delete'),
          },
        ]
      : []),
  ];
  const type = field?.type ?? (isStandard(name) ? standardFields[name].type : 'text');
  return (
    <ListItem
      data-field={name}
      className={isHeld ? 'opacity-40' : undefined}
      before={handle || undefined}
      title={title}
      detail={
        <>
          {ofPlugin?.title ?? text.types[type]} · <span dir="ltr">{name}</span>
        </>
      }
      after={
        <span className="flex items-center gap-2">
          <span className="flex flex-wrap justify-end gap-1.5 max-sm:hidden">
            {marks.map((mark) => (
              <Label key={mark}>{mark}</Label>
            ))}
          </span>
          {items.length > 0 && (
            <Menu
              align="end"
              items={items}
              trigger={(open) => (
                <IconButton {...open} icon={DotsThreeIcon} label={own.moreFor(isolate(title))} />
              )}
            />
          )}
        </span>
      }
    />
  );
}

/** For a new group, or for another name. */
function GroupForm({
  group,
  groups,
  onClose,
  reload,
}: {
  group?: FieldGroup;
  groups: FieldGroup[];
  onClose: () => void;
  reload: () => void;
}) {
  const text = useWords(fieldWords);
  const own = useWords(words);
  const groupTitle = useGroupTitle();
  const before = group && groupTitle(group);
  const [title, setTitle] = useState(before ?? '');
  const [wrong, setWrong] = useState<string>();
  const { busy, run, problem } = useTask();

  async function save() {
    const json = { title: title.trim() };
    // The server does not know which name the first group has on the screen.
    const isTaken = groups.some(
      (other) => other !== group && groupTitle(other).toLowerCase() === json.title.toLowerCase(),
    );
    const wrong = !json.title
      ? text.noGroupName
      : isTaken
        ? own.errors['field-group-taken']
        : undefined;
    setWrong(wrong);
    if (wrong) {
      return;
    }
    if (json.title === before) {
      return onClose();
    }
    const work = () =>
      group
        ? api(`/contact-fields/groups/${group.id}`, { method: 'PATCH', json })
        : api('/contact-fields/groups', { json });
    if (!(await run(work))) {
      return;
    }
    onClose();
    reload();
    toast({ title: group ? own.saved : text.groupAdded(isolate(json.title)) });
  }
  return (
    <Dialog
      open
      onClose={onClose}
      onSubmit={() => void save()}
      title={before ? text.renameTitle(isolate(before)) : text.newGroup}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{group ? own.save : text.addGroup}</Button>
        </>
      }
    >
      <Field
        autoFocus
        autoComplete="off"
        label={text.groupName}
        hint={text.groupNameHint}
        error={wrong ?? problem}
        height={44}
        maxLength={100}
        value={title}
        onChange={({ target }) => setTitle(target.value)}
      />
    </Dialog>
  );
}

function DeleteGroup({
  group,
  first,
  onClose,
  reload,
}: {
  group: FieldGroup;
  /** Where its fields go. */
  first: FieldGroup;
  onClose: () => void;
  reload: () => void;
}) {
  const text = useWords(fieldWords);
  const own = useWords(words);
  const { number } = useLanguage();
  const groupTitle = useGroupTitle();
  const { busy, run, problem } = useTask();
  const title = isolate(groupTitle(group));
  const count = group.fields.length;
  return (
    <DeleteDialog
      open
      busy={busy}
      onClose={onClose}
      title={own.deleteQuestion(title)}
      deleteLabel={text.deleteGroup}
      keepLabel={own.cancel}
      onDelete={async () => {
        const work = () => api(`/contact-fields/groups/${group.id}`, { method: 'DELETE' });
        if (!(await run(work))) {
          return;
        }
        onClose();
        reload();
        toast({ title: own.deleted(title) });
      }}
    >
      {problem ??
        (count > 0 && text.deleteGroupText(count, number(count), isolate(groupTitle(first))))}
    </DeleteDialog>
  );
}

function MoveToGroup({
  title,
  groups,
  now,
  onClose,
  onMove,
}: {
  title: string;
  groups: FieldGroup[];
  now: string;
  onClose: () => void;
  onMove: (id: string) => void;
}) {
  const text = useWords(fieldWords);
  const own = useWords(words);
  const [chosen, setChosen] = useState(now);
  return (
    <Dialog
      open
      onClose={onClose}
      onSubmit={() => {
        onClose();
        if (chosen !== now) {
          onMove(chosen);
        }
      }}
      title={text.move(isolate(title))}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button>{own.save}</Button>
        </>
      }
    >
      <GroupChoice groups={groups} value={chosen} onChange={setChosen} />
    </Dialog>
  );
}

function DeletedLine({
  field,
  reload,
  onErase,
}: {
  field: DeletedField;
  reload: () => void;
  onErase: () => void;
}) {
  const text = useWords(fieldWords);
  const when = useWhen();
  const quickly = useQuickTask();
  return (
    <ListItem
      title={field.title}
      detail={text.deletedAt(when.moment(field.deletedAt))}
      after={
        <span className="flex gap-2">
          <Button
            kind="second"
            aria-label={`${text.restore}: ${field.title}`}
            onClick={() =>
              quickly(async () => {
                await api(`/contact-fields/${field.id}/restore`, { method: 'POST' });
                reload();
                toast({ title: text.restored(isolate(field.title)) });
              })
            }
          >
            {text.restore}
          </Button>
          <Button kind="second" aria-label={`${text.erase}: ${field.title}`} onClick={onErase}>
            {text.erase}
          </Button>
        </span>
      }
    />
  );
}

function DeleteField({
  field,
  days,
  onClose,
  reload,
}: {
  field: ContactField;
  days: number;
  onClose: () => void;
  reload: () => void;
}) {
  const text = useWords(fieldWords);
  const own = useWords(words);
  const { number } = useLanguage();
  const use = useApi<Use>(`/contact-fields/${field.id}/use`);
  const { busy, run, problem } = useTask();
  const title = isolate(field.title);
  if (!use.data) {
    return (
      <Dialog
        open
        onClose={onClose}
        title={own.deleteQuestion(title)}
        actions={<Button onClick={onClose}>{own.cancel}</Button>}
      >
        <Content {...use} kind="form">
          {() => null}
        </Content>
      </Dialog>
    );
  }
  const { contacts, total } = use.data;
  if (total) {
    return <InUse title={title} use={use.data} onClose={onClose} />;
  }
  return (
    <DeleteDialog
      open
      busy={busy}
      onClose={onClose}
      title={own.deleteQuestion(title)}
      deleteLabel={text.delete}
      keepLabel={own.cancel}
      onDelete={async () => {
        if (!(await run(() => api(`/contact-fields/${field.id}`, { method: 'DELETE' })))) {
          return;
        }
        onClose();
        reload();
        toast({ title: own.deleted(title) });
      }}
    >
      {problem ?? (
        <>
          {text.filled(contacts, number(contacts))} {text.deleteText(number(days))}
          <CampaignUses type="field" id={`contact:${field.name}`} />
        </>
      )}
    </DeleteDialog>
  );
}

/** What has a merge tag of the field or compares it, with a link to each. */
function InUse({ title, use, onClose }: { title: string; use: Use; onClose: () => void }) {
  const { may } = useUser();
  const text = useWords(fieldWords);
  const { number } = useLanguage();
  const { emails, patterns, forms, segments, rules, total } = use;
  const shown = emails.length + patterns.length + forms.length + segments.length + rules;
  const hidden = total - shown;
  return (
    <Dialog
      width="medium"
      open
      onClose={onClose}
      title={text.inUseTitle(title)}
      intro={text.inUse}
      actions={<Button onClick={onClose}>{text.close}</Button>}
    >
      <List>
        {emails.map(({ id, name }) => (
          <ListItem key={id} title={name} detail={text.usesEmail} to={`/emails/${id}`} />
        ))}
        {patterns.map(({ id, name }) => (
          <ListItem key={id} title={name} detail={text.usesPattern} to={`/patterns/${id}`} />
        ))}
        {forms.map(({ id, name }) => (
          <ListItem key={id} title={name} detail={text.usesForm} to={`/forms/${id}?tab=editor`} />
        ))}
        {rules > 0 && (
          <ListItem
            title={text.usesRules(rules, number(rules))}
            to={may('duplicates.view') ? '/settings/contacts/duplicate-rules' : undefined}
          />
        )}
        {segments.map(({ id, name }) => (
          <ListItem key={id} title={name} detail={text.usesSegment} to={`/segments/${id}`} />
        ))}
        {hidden > 0 && <ListItem title={text.inUseHidden(hidden, number(hidden))} />}
      </List>
    </Dialog>
  );
}

function EraseField({
  field,
  onClose,
  reload,
}: {
  field: DeletedField;
  onClose: () => void;
  reload: () => void;
}) {
  const text = useWords(fieldWords);
  const own = useWords(words);
  const { busy, run, problem } = useTask();
  const title = isolate(field.title);
  return (
    <DeleteDialog
      open
      busy={busy}
      onClose={onClose}
      title={text.eraseQuestion(title)}
      deleteLabel={text.erase}
      keepLabel={own.cancel}
      onDelete={async () => {
        const work = () => api(`/contact-fields/${field.id}/values`, { method: 'DELETE' });
        if (!(await run(work))) {
          return;
        }
        onClose();
        reload();
        toast({ title: text.erased(title) });
      }}
    >
      {problem ?? text.eraseText}
    </DeleteDialog>
  );
}
