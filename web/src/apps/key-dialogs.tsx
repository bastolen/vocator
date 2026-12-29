import { KeyIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { api } from '@vocator/plugin-kit/screen';
import { Button, Code, DeleteDialog, Dialog, Notice, Radios } from '@vocator/ui-kit';

import { useTask } from '../use-task.ts';
import { useAppWords, type App } from './apps.ts';

/** The only time that anyone sees the key. It is never in the address or in the history. */
export function KeyDialog({
  app,
  value,
  onClose,
}: {
  app: Pick<App, 'id' | 'name' | 'access'>;
  /** Empty for an app without a secret. */
  value: string | null;
  onClose: () => void;
}) {
  const text = useAppWords(app.access);
  return (
    <Dialog
      open
      width="medium"
      icon={KeyIcon}
      title={value ? text.keyTitle(app.name) : text.idTitle(app.name)}
      intro={value ? text.keyText : text.idText}
      onClose={onClose}
      actions={<Button onClick={onClose}>{value ? text.keyDone : text.done}</Button>}
    >
      {app.access !== 'key' && (
        <div>
          <h3 className="mb-1.5 font-semibold">{text.clientId}</h3>
          <Code label={text.copyOf(text.clientId)}>{app.id}</Code>
        </div>
      )}
      {value && (
        <div>
          {app.access !== 'key' && <h3 className="mb-1.5 font-semibold">{text.about}</h3>}
          <Code label={text.copyKey}>{value}</Code>
        </div>
      )}
      {value && <p className="text-text-muted">{text.keySafe}</p>}
    </Dialog>
  );
}

export function NewKeyDialog({
  app,
  onClose,
  onMade,
}: {
  app: App;
  onClose: () => void;
  onMade: (key: string) => void;
}) {
  const text = useAppWords(app.access);
  const [oldKey, setOldKey] = useState<'stop' | 'day'>('stop');
  const { busy, run, problem } = useTask();

  const submit = () =>
    run(async () => {
      const reason = { text: text.reasonKey(app.name), action: text.makeKey };
      const { key } = await api<{ key: string }>(`/apps/${app.id}/key`, {
        json: { oldKey },
        reason,
      });
      onMade(key);
    });

  return (
    <Dialog
      open
      large
      title={text.newKeyTitle(app.name)}
      intro={text.newKeyText}
      onClose={onClose}
      onSubmit={submit}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {text.cancel}
          </Button>
          <Button busy={busy}>{text.makeKey}</Button>
        </>
      }
    >
      {problem && <Notice tone="bad" title={problem} />}
      <Radios
        label={text.oldKeyLabel}
        value={oldKey}
        onChange={setOldKey}
        options={[
          { value: 'stop', label: text.oldKeyStop, detail: text.oldKeyStopDetail },
          { value: 'day', label: text.oldKeyDay, detail: text.oldKeyDayDetail },
        ]}
      />
    </Dialog>
  );
}

export function DeleteAppDialog({
  app,
  onClose,
  onDeleted,
}: {
  app: App;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const text = useAppWords(app.access);
  const { busy, run, problem } = useTask();
  return (
    <DeleteDialog
      open
      busy={busy}
      onClose={onClose}
      onDelete={async () => {
        const reason = { text: text.reasonDelete(app.name), action: text.delete };
        if (await run(() => api(`/apps/${app.id}`, { method: 'DELETE', reason }))) {
          onDeleted();
        }
      }}
      title={text.deleteTitle(app.name)}
      deleteLabel={text.deleteApp}
    >
      {problem ?? text.deleteText}
    </DeleteDialog>
  );
}
