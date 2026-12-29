import { CopyIcon, DotsThreeIcon, PencilSimpleIcon, TrashIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  DeleteDialog,
  Dialog,
  IconButton,
  List,
  ListItem,
  Menu,
  toast,
  useWords,
  type MenuItem,
} from '@vocator/ui-kit';

import { CampaignUses } from '../campaigns/uses.tsx';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { SegmentFields } from './new-segment.tsx';
import type { SegmentRow } from './use-segments.ts';
import { segmentWords } from './words.ts';

interface Props {
  segment: Pick<SegmentRow, 'id' | 'name' | 'description' | 'closed'>;
  onChanged: () => void;
  onDeleted: () => void;
}

const isolate = (name: string) => `\u2068${name}\u2069`;

/** The name, a copy and deleting, for whoever may do that. */
export function SegmentMenu({ segment, onChanged, onDeleted }: Props) {
  const text = useWords(segmentWords);
  const own = useWords(words);
  const { may } = useUser();
  const [open, setOpen] = useState<'edit' | 'copy' | 'delete'>();
  const onClose = () => setOpen(undefined);
  const items: MenuItem[] = [];
  if (may('segments.edit') && !segment.closed) {
    items.push(
      { label: text.edit, icon: PencilSimpleIcon, onSelect: () => setOpen('edit') },
      { label: text.copy, icon: CopyIcon, onSelect: () => setOpen('copy') },
    );
  }
  if (may('segments.delete')) {
    if (items.length) {
      items.push('divider');
    }
    const onSelect = () => setOpen('delete');
    items.push({ label: own.delete, icon: TrashIcon, danger: true, onSelect });
  }
  if (!items.length) {
    return null;
  }
  return (
    <>
      <Menu
        align="end"
        items={items}
        trigger={(open) => (
          <IconButton {...open} icon={DotsThreeIcon} label={own.moreFor(isolate(segment.name))} />
        )}
      />
      {(open === 'edit' || open === 'copy') && (
        <Named key={open} asCopy={open === 'copy'} {...{ segment, onClose, onChanged }} />
      )}
      {open === 'delete' && <Delete {...{ segment, onClose, onDeleted }} />}
    </>
  );
}

function Named({
  segment,
  asCopy,
  onClose,
  onChanged,
}: Omit<Props, 'onDeleted'> & { asCopy: boolean; onClose: () => void }) {
  const text = useWords(segmentWords);
  const own = useWords(words);
  const navigate = useNavigate();
  const [name, setName] = useState(asCopy ? text.copyOf(segment.name).slice(0, 100) : segment.name);
  const [description, setDescription] = useState(segment.description);
  const { busy, run, problem } = useTask();
  const save = () =>
    run(async () => {
      if (!asCopy) {
        await api(`/segments/${segment.id}`, { method: 'PATCH', json: { name, description } });
        toast({ title: own.saved });
        onClose();
        return onChanged();
      }
      const { id } = await api<{ id: string }>(`/segments/${segment.id}/copy`, {
        json: { name, description },
      });
      toast({ title: text.copied(isolate(segment.name)) });
      onClose();
      void navigate(`/segments/${id}`);
    });
  return (
    <Dialog
      large
      open
      onClose={onClose}
      onSubmit={save}
      title={asCopy ? text.copy : text.edit}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{asCopy ? text.copy : text.save}</Button>
        </>
      }
    >
      <SegmentFields
        {...{ name, description, problem }}
        onName={setName}
        onDescription={setDescription}
      />
    </Dialog>
  );
}

/** Shows which segments have a rule about it. While there is one, it cannot be deleted. */
function Delete({
  segment,
  onClose,
  onDeleted,
}: Omit<Props, 'onChanged'> & { onClose: () => void }) {
  const text = useWords(segmentWords);
  const own = useWords(words);
  const use = useApi<{ segments: { id: string; name: string }[] }>(`/segments/${segment.id}/use`);
  const { busy, run, problem } = useTask();
  const name = isolate(segment.name);
  const close = <Button onClick={onClose}>{text.close}</Button>;
  if (!use.data) {
    return (
      <Dialog open onClose={onClose} title={own.deleteQuestion(name)} actions={close}>
        <Content {...use} kind="form">
          {() => null}
        </Content>
      </Dialog>
    );
  }
  const { segments } = use.data;
  if (segments.length) {
    return (
      <Dialog
        open
        onClose={onClose}
        title={text.inUseTitle(name)}
        intro={text.inUse}
        actions={close}
      >
        <List>
          {segments.map(({ id, name }) => (
            <ListItem key={id} title={name} to={`/segments/${id}`} />
          ))}
        </List>
      </Dialog>
    );
  }
  return (
    <DeleteDialog
      open
      busy={busy}
      onClose={onClose}
      title={own.deleteQuestion(name)}
      deleteLabel={text.delete}
      keepLabel={own.cancel}
      onDelete={async () => {
        if (!(await run(() => api(`/segments/${segment.id}`, { method: 'DELETE' })))) {
          return;
        }
        toast({ title: own.deleted(name) });
        onDeleted();
      }}
    >
      {problem ? <span className="text-danger">{problem}</span> : text.deleteText}
      <CampaignUses type="segment" id={segment.id} />
    </DeleteDialog>
  );
}
