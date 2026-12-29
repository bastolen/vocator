import {
  DotsThreeIcon,
  FileArrowDownIcon,
  FlowArrowIcon,
  TagIcon,
  TrashIcon,
  UserCircleIcon,
} from '@phosphor-icons/react';
import { useRef, useState, type ReactNode } from 'react';

import { api, ApiError, useUser } from '@vocator/plugin-kit/screen';
import {
  Avatar,
  BulkBar,
  Button,
  ChoiceField,
  DeleteDialog,
  Dialog,
  Menu,
  Notice,
  Progress,
  Stack,
  TagField,
  useLanguage,
  useWords,
  type MenuItem,
} from '@vocator/ui-kit';

import { campaignWords } from '../campaigns/words.ts';
import { useContactActions } from '../plugin-parts.tsx';
import { useTask } from '../use-task.ts';
import { WaitsFor } from '../waits-for.tsx';
import { words } from '../words.ts';
import { CampaignChoice } from './add-to-campaign.tsx';
import { bulkWords } from './bulk-words.ts';
import { exportWords } from './export-words.ts';
import { ExportDialog } from './export.tsx';
import { useAbout, type BulkChange, type BulkKind, type Target } from './use-bulk.ts';
import type { AboutContacts, Search } from './use-contacts.ts';
import { contactWords } from './words.ts';

/** From here on, someone types the number before they delete. It is more than one page. */
const aLot = 51;

const look = { kind: 'second', size: 'small' } as const;

type Open =
  | { kind: 'tags' | 'owner' | 'campaign' | 'delete' | 'export' }
  | { kind: 'plugin'; id: string; title: string };

/** To choose a campaign, someone has to see which ones there are. */
const mayStart = (may: (permission: string) => boolean) =>
  may('campaigns.view') && may('campaigns.run');

/** Whether someone can do anything with a selection. */
export function useMaySelect() {
  const { may } = useUser();
  const actions = useContactActions();
  const known = ['contacts.edit', 'contacts.delete', 'contacts.export'];
  return known.some(may) || mayStart(may) || actions.length > 0;
}

/** What someone can do with the contacts that they selected. */
export function BulkActions({
  target,
  label,
  selected,
  about,
  order,
  shown,
  onStarted,
  onClear,
}: {
  target: Target;
  label: string;
  /** How many contacts are selected. */
  selected: number;
  about?: AboutContacts;
  /** The order and the columns of the list, for an export. */
  order: Pick<Search, 'sort' | 'down'>;
  shown: string[];
  onStarted: (change: BulkChange) => void;
  onClear: () => void;
}) {
  const text = useWords(bulkWords);
  const own = useWords(words);
  const file = useWords(exportWords);
  const campaign = useWords(campaignWords);
  const { may } = useUser();
  const [open, setOpen] = useState<Open>();
  const more: MenuItem[] = useContactActions().map(({ id, title, pluginName }) => ({
    label: own.fromPlugin(title, pluginName),
    onSelect: () => setOpen({ kind: 'plugin', id, title }),
  }));
  if (mayStart(may)) {
    const onSelect = () => setOpen({ kind: 'campaign' });
    more.unshift({ label: campaign.addPerson, icon: FlowArrowIcon, onSelect });
  }
  const mayEdit = may('contacts.edit');
  const mayDelete = may('contacts.delete');
  // One thing in a menu is a step too many.
  if (mayDelete && more.length) {
    const onSelect = () => setOpen({ kind: 'delete' });
    more.push('divider', { label: text.delete, icon: TrashIcon, danger: true, onSelect });
  }
  const dialog = {
    ...{ target, selected },
    onClose: () => setOpen(undefined),
    onStarted(change: BulkChange) {
      setOpen(undefined);
      onStarted(change);
    },
  };
  return (
    <>
      <BulkBar label={label} onClose={onClear}>
        {mayEdit && (
          <>
            <Button {...look} icon={TagIcon} onClick={() => setOpen({ kind: 'tags' })}>
              {text.tags}
            </Button>
            <Button {...look} icon={UserCircleIcon} onClick={() => setOpen({ kind: 'owner' })}>
              {text.owner}
            </Button>
          </>
        )}
        {may('contacts.export') && (
          <Button {...look} icon={FileArrowDownIcon} onClick={() => setOpen({ kind: 'export' })}>
            {file.export}
          </Button>
        )}
        {more.length > 0 ? (
          <Menu
            align="end"
            items={more}
            trigger={(open) => (
              <Button {...open} {...look} icon={DotsThreeIcon}>
                {text.more}
              </Button>
            )}
          />
        ) : (
          mayDelete && (
            <Button {...look} icon={TrashIcon} onClick={() => setOpen({ kind: 'delete' })}>
              {text.delete}
            </Button>
          )
        )}
      </BulkBar>
      {open?.kind === 'tags' && <TagsDialog {...dialog} tags={about?.tags} />}
      {open?.kind === 'owner' && <OwnerDialog {...dialog} owners={about?.owners} />}
      {open?.kind === 'plugin' && <PluginDialog {...dialog} action={open.id} title={open.title} />}
      {open?.kind === 'campaign' && <CampaignDialog {...dialog} />}
      {open?.kind === 'delete' && <DeleteMany {...dialog} />}
      {open?.kind === 'export' && (
        <ExportDialog
          {...{ target, selected, order, shown }}
          name={own.contacts}
          onClose={dialog.onClose}
        />
      )}
    </>
  );
}

interface DialogProps {
  target: Target;
  selected: number;
  onClose: () => void;
  onStarted: (change: BulkChange) => void;
}

function TagsDialog({ tags, ...props }: DialogProps & { tags?: string[] }) {
  const text = useWords(bulkWords);
  const contact = useWords(contactWords);
  const [add, setAdd] = useState<string[]>([]);
  const [remove, setRemove] = useState<string[]>([]);
  return (
    <ChangeDialog
      {...props}
      kind="tags"
      title={text.tagsTitle}
      change={add.length + remove.length ? { kind: 'tags', add, remove } : undefined}
      missing={text.tagsNeeded}
    >
      {(error) => (
        <>
          <TagField
            label={text.addTags}
            hint={contact.tagsHint}
            error={error}
            values={add}
            suggestions={tags}
            onChange={(next) => {
              setAdd(next);
              // Never both.
              setRemove(without(remove, next));
            }}
          />
          <TagField
            label={text.removeTags}
            values={remove}
            suggestions={tags}
            onChange={(next) => {
              setRemove(next);
              setAdd(without(add, next));
            }}
          />
        </>
      )}
    </ChangeDialog>
  );
}

/** Tags do not look at capitals. */
const without = (tags: string[], others: string[]) =>
  tags.filter((tag) => !others.some((other) => other.toLowerCase() === tag.toLowerCase()));

function OwnerDialog({
  owners = [],
  ...props
}: DialogProps & { owners?: AboutContacts['owners'] }) {
  const text = useWords(bulkWords);
  const contact = useWords(contactWords);
  const [owner, setOwner] = useState('');
  return (
    <ChangeDialog
      {...props}
      kind="owner"
      title={text.ownerTitle}
      change={owner ? { kind: 'owner', ownerId: owner === 'none' ? null : owner } : undefined}
      missing={text.ownerNeeded}
    >
      {(error) => (
        <ChoiceField
          label={text.newOwner}
          hint={contact.ownerHint}
          error={error}
          placeholder={text.chooseOwner}
          value={owner}
          options={[
            { value: 'none', label: contact.noOwner },
            ...owners.map(({ id, name }) => ({
              ...{ value: id, label: name },
              before: <Avatar name={name} size={24} />,
            })),
          ]}
          onChange={setOwner}
        />
      )}
    </ChangeDialog>
  );
}

function CampaignDialog(props: DialogProps) {
  const text = useWords(campaignWords);
  const [campaign, setCampaign] = useState('');
  return (
    <ChangeDialog
      {...props}
      kind="campaign"
      title={text.addPerson}
      change={campaign ? { kind: 'campaign', campaign } : undefined}
      missing={text.campaignNeeded}
      button={text.addPerson}
    >
      {(error) => (
        <>
          <p className="text-text-muted">{text.addPeopleText}</p>
          <CampaignChoice value={campaign} onChange={setCampaign} error={error} />
        </>
      )}
    </ChangeDialog>
  );
}

function PluginDialog({
  action,
  title,
  ...props
}: DialogProps & { action: string; title: string }) {
  const text = useWords(bulkWords);
  return (
    <ChangeDialog
      {...props}
      kind="plugin"
      title={title}
      change={{ kind: 'plugin', action }}
      button={text.start}
    />
  );
}

function ChangeDialog({
  kind,
  title,
  change,
  missing,
  button,
  children,
  ...props
}: DialogProps & {
  kind: BulkKind;
  title: string;
  /** Nothing as long as someone did not choose. */
  change?: object;
  missing?: string;
  button?: string;
  children?: (error?: string) => ReactNode;
}) {
  const text = useWords(bulkWords);
  const own = useWords(words);
  const { number } = useLanguage();
  const { target, onClose, onStarted } = props;
  const { total, intro } = useAbout(props, kind);
  const { busy, run, problem } = useTask();
  const [tried, setTried] = useState(false);
  const fields = useRef<HTMLDivElement>(null);
  function start() {
    if (!total) {
      return;
    }
    if (!change) {
      setTried(true);
      fields.current?.querySelector<HTMLElement>('input, button')?.focus();
      return;
    }
    void run(async () =>
      onStarted(await api<BulkChange>('/contacts/bulk', { json: { target, change } })),
    );
  }
  return (
    <Dialog
      open
      onClose={onClose}
      onSubmit={start}
      width="medium"
      title={title}
      intro={<span role="status">{intro}</span>}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy} disabled={!total}>
            {button ?? (total ? text.change(total, number(total)) : own.save)}
          </Button>
        </>
      }
    >
      {(problem || children) && (
        <Stack>
          {problem && <Notice tone="bad" title={problem} />}
          <div ref={fields} className="flex flex-col gap-5">
            {children?.(tried && !change ? missing : undefined)}
          </div>
        </Stack>
      )}
    </Dialog>
  );
}

function DeleteMany(props: DialogProps) {
  const text = useWords(bulkWords);
  const own = useWords(words);
  const { number } = useLanguage();
  const { target, selected, onClose, onStarted } = props;
  const { total, intro, missing, again } = useAbout(props, 'delete');
  const { busy, run, problem } = useTask();
  const count = total ?? selected;
  const shown = number(count);
  return (
    <DeleteDialog
      // Another number has to be typed again.
      key={count}
      open
      busy={busy || total === undefined}
      onClose={onClose}
      title={text.deleteTitle(count, shown)}
      deleteLabel={text.deleteAction(count, shown)}
      keepLabel={own.cancel}
      typeToConfirm={count >= aLot ? String(count) : undefined}
      onDelete={() =>
        total &&
        void run(async () => {
          try {
            const action = text.deleteAction(total, shown);
            const reason = { text: text.reason(total, shown), action };
            const json = { target, expected: total };
            onStarted(await api<BulkChange>('/contacts/bulk/delete', { json, reason }));
          } catch (error) {
            if (error instanceof ApiError && error.code === 'bulk-changed') {
              again();
            }
            throw error;
          }
        })
      }
    >
      {total !== 0 && text.deleteText}
      {(total === 0 || missing > 0) && <span className="mt-2 block">{intro}</span>}
      {problem && (
        <span role="alert" className="mt-2 block font-semibold text-danger">
          {problem}
        </span>
      )}
    </DeleteDialog>
  );
}

const busyWords = {
  tags: 'changing',
  owner: 'changing',
  plugin: 'changing',
  campaign: 'adding',
  delete: 'deleting',
} as const;

/** How far the changes are that a command on the server does. */
export function BulkProgress({
  changes,
  onStop,
}: {
  changes: BulkChange[];
  onStop: (id: string) => void;
}) {
  const text = useWords(bulkWords);
  const { number } = useLanguage();
  return changes.map(({ id, kind, total, done, waiting }) => {
    const title = text[busyWords[kind]](total, number(total));
    return (
      <Notice
        key={id}
        stacked
        title={title}
        action={
          <Button kind="second" aria-label={`${text.stop}: ${title}`} onClick={() => onStop(id)}>
            {text.stop}
          </Button>
        }
      >
        {waiting ? (
          <WaitsFor command="bulk-change:run" />
        ) : (
          <span className="block">{text.goesOn}</span>
        )}
        {(!waiting || done > 0) && (
          <div className="mt-3">
            <Progress label={title} value={done} max={total} />
          </div>
        )}
      </Notice>
    );
  });
}
