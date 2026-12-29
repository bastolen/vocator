import { CopyIcon, DotsThreeIcon, PencilSimpleIcon, TrashIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  DeleteDialog,
  Dialog,
  Field,
  IconButton,
  Menu,
  toast,
  useLanguage,
  useWords,
  type MenuItem,
} from '@vocator/ui-kit';

import { CampaignUses } from '../campaigns/uses.tsx';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { formWords } from './words.ts';

interface Props {
  form: { id: string; name: string };
  /** For a form that is open: saves what is still on its way, and says whether that worked. */
  beforeCopy?: () => Promise<boolean>;
  onRenamed: () => void;
  onDeleted: () => void;
}

/** The name, a copy and deleting, for whoever may do that. */
export function FormMenu({ form, beforeCopy, onRenamed, onDeleted }: Props) {
  const text = useWords(formWords);
  const own = useWords(words);
  const { may } = useUser();
  const navigate = useNavigate();
  const { busy, run, problem, clear } = useTask();
  const [open, setOpen] = useState<'rename' | 'copy' | 'delete'>();
  const { id, name } = form;
  const items: MenuItem[] = [];
  const start = (what: 'rename' | 'copy' | 'delete') => () => {
    clear();
    setOpen(what);
  };
  if (may('forms.edit')) {
    items.push({ label: text.rename, icon: PencilSimpleIcon, onSelect: start('rename') });
    items.push({ label: text.copy, icon: CopyIcon, onSelect: start('copy') });
  }
  if (may('forms.delete')) {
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
      await api(`/forms/${id}/name`, { method: 'PUT', json: { name } });
      toast({ title: text.renamed(isolate(name.trim())) });
      onClose();
      onRenamed();
    });
  const copy = (name: string) =>
    run(async () => {
      if (beforeCopy && !(await beforeCopy())) {
        return onClose();
      }
      const copy = await api<{ id: string }>(`/forms/${id}/copy`, { json: { name } });
      toast({ title: text.copied(isolate(name.trim())) });
      onClose();
      void navigate(`/forms/${copy.id}`);
    });
  async function remove() {
    if (!(await run(() => api(`/forms/${id}`, { method: 'DELETE' })))) {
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
        <Named
          {...{ busy, problem, onClose }}
          title={text.copy}
          name={text.copyOf(name).slice(0, 200)}
          onSave={copy}
        />
      )}
      {open === 'delete' && (
        <DeleteDialog
          open
          busy={busy}
          onClose={onClose}
          onDelete={remove}
          title={own.deleteQuestion(name)}
          deleteLabel={text.deleteForm}
        >
          {problem ? (
            <span className="text-danger">{problem}</span>
          ) : (
            <>
              {text.deleteText} <Uses id={id} />
            </>
          )}
          <CampaignUses type="form" id={id} />
        </DeleteDialog>
      )}
    </>
  );
}

/** Where the form is, so nobody takes it away from a page without knowing. */
function Uses({ id }: { id: string }) {
  const text = useWords(formWords);
  const { locale } = useLanguage();
  const { data } = useApi<{ uses: { id: string; name: string }[]; hidden: number }>(
    `/forms/${id}/uses`,
  );
  if (!data?.uses.length) {
    return data?.hidden ? text.usedElsewhere : null;
  }
  const names = data.uses.map(({ name }) => isolate(name));
  return (
    <>
      {text.usedOn(new Intl.ListFormat(locale).format(names))}
      {data.hidden > 0 && ` ${text.usedElsewhere}`}
    </>
  );
}

/** A name can have another direction than the sentence. */
export const isolate = (name: string) => `\u2068${name}\u2069`;

/** Asks for a name. The button says the same as the title. */
export function Named({
  title,
  name: first,
  hint,
  busy,
  problem,
  onClose,
  onSave,
}: {
  title: string;
  name: string;
  hint?: string;
  busy: boolean;
  problem?: string;
  onClose: () => void;
  onSave: (name: string) => void;
}) {
  const text = useWords(formWords);
  const own = useWords(words);
  const [name, setName] = useState(first);
  return (
    <Dialog
      large
      open
      onClose={onClose}
      onSubmit={() => onSave(name)}
      title={title}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{title}</Button>
        </>
      }
    >
      <Field
        label={text.name}
        hint={hint}
        error={problem}
        autoComplete="off"
        height={44}
        maxLength={200}
        autoFocus
        required
        value={name}
        onChange={({ target }) => setName(target.value)}
      />
    </Dialog>
  );
}
