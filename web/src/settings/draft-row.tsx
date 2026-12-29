import { useState, type ReactNode } from 'react';

import { SettingRow } from '@vocator/ui-kit';

import { SettingDialog, type SettingDraft } from './setting-dialog.tsx';

interface DraftRowProps<Data> {
  name: string;
  note?: string;
  value: ReactNode;
  /** What it is called in `.env`, when it is set there. */
  env?: string;
  mayEdit: boolean;
  data: Data;
  /** The fields in the dialog, and how to save them. */
  useDraft: (data: Data) => SettingDraft;
  reload: () => void;
}

/** A row with a dialog of its own. The dialog is only there while it is open. */
export function DraftRow<Data>({
  name,
  note,
  value,
  env,
  mayEdit,
  data,
  useDraft,
  reload,
}: DraftRowProps<Data>) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <SettingRow
        {...{ name, note, value, env }}
        onEdit={mayEdit ? () => setOpen(true) : undefined}
      />
      {open && <DraftDialog {...{ name, data, useDraft, reload }} onClose={() => setOpen(false)} />}
    </>
  );
}

function DraftDialog<Data>({
  name,
  data,
  useDraft,
  reload,
  onClose,
}: Pick<DraftRowProps<Data>, 'name' | 'data' | 'useDraft' | 'reload'> & { onClose: () => void }) {
  return <SettingDialog title={name} draft={useDraft(data)} onSaved={reload} onClose={onClose} />;
}
