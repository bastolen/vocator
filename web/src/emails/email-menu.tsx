import { CopyIcon, DotsThreeIcon, LayoutIcon, TrashIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { api, useUser } from '@vocator/plugin-kit/screen';
import { DeleteDialog, IconButton, Menu, toast, useWords, type MenuItem } from '@vocator/ui-kit';

import type { EmailKind } from '../../../server/src/unsubscribing.ts';
import { CampaignUses } from '../campaigns/uses.tsx';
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
  const { busy, run, problem } = useTask();

  async function remove() {
    if (!(await run(() => api(`/emails/${id}`, { method: 'DELETE' })))) {
      return;
    }
    toast({ title: own.deleted(name) });
    onDeleted();
  }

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
      {deleting && (
        <DeleteDialog
          open
          busy={busy}
          onClose={() => setDeleting(false)}
          onDelete={remove}
          title={own.deleteQuestion(name)}
          deleteLabel={text.deleteEmail}
        >
          {problem ?? text.deleteText}
          <CampaignUses type="email" id={id} />
        </DeleteDialog>
      )}
    </>
  );
}
