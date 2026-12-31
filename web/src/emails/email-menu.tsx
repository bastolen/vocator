import { CopyIcon, DotsThreeIcon, LayoutIcon, TrashIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  DeleteDialog,
  Dialog,
  IconButton,
  Menu,
  toast,
  useWords,
  type MenuItem,
} from '@vocator/ui-kit';

import type { EmailKind } from '../../../server/src/unsubscribing.ts';
import { CampaignUses } from '../campaigns/uses.tsx';
import { InUse } from '../segments/in-use.tsx';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import type { Draft } from './draft.ts';
import { CopyEmail } from './kind.tsx';
import { SaveTemplate } from './templates.tsx';
import { emailWords } from './words.ts';

/** Copying, saving as a template and deleting, for whoever may do that. */
export function EmailMenu({
  id,
  name,
  kind,
  draft,
  onDeleted,
}: {
  id: string;
  name: string;
  kind: EmailKind;
  /** When the email is open. It is saved first, so a copy or a template has everything. */
  draft?: Draft;
  onDeleted: () => void;
}) {
  const text = useWords(emailWords);
  const own = useWords(words);
  const me = useUser();
  const [copying, setCopying] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const items: MenuItem[] = [];
  if (me.may('emails.edit')) {
    items.push({ label: text.copy, icon: CopyIcon, onSelect: () => setCopying(true) });
    items.push({ label: text.saveTemplate, icon: LayoutIcon, onSelect: () => setSaving(true) });
  }
  if (me.may('emails.delete')) {
    if (items.length) {
      items.push('divider');
    }
    const onSelect = () => setDeleting(true);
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
        trigger={(open) => <IconButton {...open} icon={DotsThreeIcon} label={own.moreFor(name)} />}
      />
      {copying && <CopyEmail {...{ id, name, kind, draft }} onClose={() => setCopying(false)} />}
      {saving && <SaveTemplate {...{ id, name, draft }} onClose={() => setSaving(false)} />}
      {deleting && <Delete {...{ id, name, onDeleted }} onClose={() => setDeleting(false)} />}
    </>
  );
}

/** Shows which segments have a rule about it. While there is one, it cannot be deleted. */
function Delete({
  id,
  name,
  onClose,
  onDeleted,
}: {
  id: string;
  name: string;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const text = useWords(emailWords);
  const own = useWords(words);
  const use = useApi<{
    count: number;
    segments: { id: string; name: string }[];
    hasFixes?: boolean;
  }>(`/emails/${id}/segments`);
  const { busy, run, problem } = useTask();
  if (!use.data) {
    const close = <Button onClick={onClose}>{own.cancel}</Button>;
    return (
      <Dialog open onClose={onClose} title={own.deleteQuestion(name)} actions={close}>
        <Content {...use} kind="form">
          {() => null}
        </Content>
      </Dialog>
    );
  }
  if (use.data.count) {
    return <InUse {...{ name, onClose }} segments={use.data.segments} />;
  }
  async function remove() {
    if (!(await run(() => api(`/emails/${id}`, { method: 'DELETE' })))) {
      return;
    }
    toast({ title: own.deleted(name) });
    onDeleted();
  }
  return (
    <DeleteDialog
      open
      busy={busy}
      onClose={onClose}
      onDelete={remove}
      title={own.deleteQuestion(name)}
      deleteLabel={text.deleteEmail}
    >
      {problem ?? text.deleteText}
      {use.data.hasFixes && <span className="mt-2 block">{text.deleteFixes}</span>}
      <CampaignUses type="email" id={id} />
    </DeleteDialog>
  );
}
