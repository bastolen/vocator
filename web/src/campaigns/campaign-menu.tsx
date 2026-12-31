import {
  ClockCounterClockwiseIcon,
  CopyIcon,
  DotsThreeIcon,
  FlaskIcon,
  FolderSimpleIcon,
  PencilSimpleIcon,
  TrashIcon,
} from '@phosphor-icons/react';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import { api, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  DeleteDialog,
  Dialog,
  Field,
  IconButton,
  Menu,
  Stack,
  toast,
  useWords,
  type MenuItem,
} from '@vocator/ui-kit';

import type { CampaignStart } from '../../../server/src/campaign-content.ts';
import { CategoryField } from '../categories/tools.tsx';
import { categoryWords } from '../categories/words.ts';
import { isolate, Named } from '../forms/form-menu.tsx';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import type { State } from './live.tsx';
import { newStart, StartChoice } from './start-choice.tsx';
import { useChoices } from './use-choices.ts';
import { CampaignUses } from './uses.tsx';
import { campaignWords } from './words.ts';

interface Props {
  campaign: { id: string; name: string; status: State['status'] };
  /** What it starts with now, when that is known. */
  startNow?: CampaignStart;
  /** For a campaign that is open: saves what is still on its way, and says whether that worked. */
  beforeCopy?: () => Promise<boolean>;
  /** Shows the versions, for a campaign that was live. */
  onVersions?: () => void;
  /** Tests the draft with one person. */
  onTest?: () => void;
  onRenamed: () => void;
  /** After someone closed the dialog with the categories. */
  onCategories?: () => void;
  onDeleted: () => void;
}

/** The name, a copy and deleting, for whoever may do that. */
export function CampaignMenu({
  campaign,
  startNow,
  beforeCopy,
  onVersions,
  onTest,
  onRenamed,
  onCategories,
  onDeleted,
}: Props) {
  const text = useWords(campaignWords);
  const own = useWords(words);
  const { may } = useUser();
  const navigate = useNavigate();
  const { busy, run, problem, clear } = useTask();
  const [open, setOpen] = useState<'rename' | 'copy' | 'categories' | 'delete'>();
  const { id, name } = campaign;
  const items: MenuItem[] = [];
  const start = (what: 'rename' | 'copy' | 'categories' | 'delete') => () => {
    clear();
    setOpen(what);
  };
  if (onTest) {
    items.push({ label: text.test, icon: FlaskIcon, onSelect: onTest });
  }
  if (onVersions) {
    items.push({ label: text.versions, icon: ClockCounterClockwiseIcon, onSelect: onVersions });
  }
  if (may('campaigns.edit')) {
    items.push({ label: text.rename, icon: PencilSimpleIcon, onSelect: start('rename') });
    items.push({ label: text.copy, icon: CopyIcon, onSelect: start('copy') });
  }
  // The canvas leaves no room for them, so they have a dialog.
  if (may('categories.view')) {
    const onSelect = start('categories');
    items.push({ label: own.categories, icon: FolderSimpleIcon, onSelect });
  }
  // One that is live has to stop first, also during a pause.
  if (may('campaigns.delete') && !['live', 'paused'].includes(campaign.status)) {
    if (items.length) {
      items.push('divider');
    }
    items.push({ label: own.delete, icon: TrashIcon, danger: true, onSelect: start('delete') });
  }
  if (!items.length) {
    return null;
  }
  const onClose = () => setOpen(undefined);
  const rename = (name: string) =>
    run(async () => {
      await api(`/campaigns/${id}/name`, { method: 'PUT', json: { name } });
      toast({ title: text.renamed(isolate(name.trim())) });
      onClose();
      onRenamed();
    });
  const copy = (name: string, start: CampaignStart) =>
    run(async () => {
      if (beforeCopy && !(await beforeCopy())) {
        return onClose();
      }
      const json = { name, start };
      const copy = await api<{ id: string }>(`/campaigns/${id}/copy`, { json });
      toast({ title: text.copied(isolate(name.trim())) });
      onClose();
      void navigate(`/campaigns/${copy.id}`);
    });
  async function remove() {
    if (!(await run(() => api(`/campaigns/${id}`, { method: 'DELETE' })))) {
      return;
    }
    toast({ title: own.deleted(name) });
    onDeleted();
  }
  return (
    <>
      <Menu
        align="end"
        items={items}
        trigger={(open) => <IconButton {...open} icon={DotsThreeIcon} label={own.moreFor(name)} />}
      />
      {open === 'rename' && (
        <Named {...{ busy, problem, onClose }} title={text.rename} name={name} onSave={rename} />
      )}
      {open === 'copy' && (
        <Copy {...{ busy, problem, onClose, startNow }} name={name} onCopy={copy} />
      )}
      {open === 'categories' && (
        <CategoriesOf
          {...{ id, name }}
          onClose={() => {
            onClose();
            onCategories?.();
          }}
        />
      )}
      {open === 'delete' && (
        <DeleteDialog
          open
          busy={busy}
          onClose={onClose}
          onDelete={remove}
          title={own.deleteQuestion(name)}
          deleteLabel={text.deleteCampaign}
        >
          {problem ? <span className="text-danger">{problem}</span> : text.deleteText}
          <CampaignUses type="campaign" id={id} />
        </DeleteDialog>
      )}
    </>
  );
}

/** Every change is saved at once, so there is only a button to close it. */
function CategoriesOf({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const text = useWords(categoryWords);
  const own = useWords(words);
  return (
    <Dialog
      large
      open
      onClose={onClose}
      title={own.categories}
      intro={<bdi>{name}</bdi>}
      actions={<Button onClick={onClose}>{text.done}</Button>}
    >
      <CategoryField hideLabel kind="campaigns" id={id} />
    </Dialog>
  );
}

/** A copy can start with something else, so this asks for that again. */
function Copy({
  name: first,
  startNow = newStart('form'),
  busy,
  problem,
  onClose,
  onCopy,
}: {
  name: string;
  startNow?: CampaignStart;
  busy: boolean;
  problem?: string;
  onClose: () => void;
  onCopy: (name: string, start: CampaignStart) => void;
}) {
  const text = useWords(campaignWords);
  const own = useWords(words);
  const [name, setName] = useState(text.copyOf(first).slice(0, 200));
  const [start, setStart] = useState(startNow);
  const choices = useChoices().data;
  return (
    <Dialog
      large
      open
      onClose={onClose}
      onSubmit={() => onCopy(name, start)}
      title={text.copy}
      intro={text.copyText}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{text.copy}</Button>
        </>
      }
    >
      <Stack className="gap-5!">
        <Field
          label={text.name}
          error={problem}
          autoComplete="off"
          height={44}
          maxLength={200}
          autoFocus
          required
          value={name}
          onChange={({ target }) => setName(target.value)}
        />
        <StartChoice {...{ start, choices }} onChange={setStart} />
      </Stack>
    </Dialog>
  );
}
