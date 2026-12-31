import { DotsThreeIcon, PencilSimpleIcon, TrashIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { api, useUser } from '@vocator/plugin-kit/screen';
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

import { isolate } from '../activity-sentence.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { categoryWords } from './words.ts';

interface Category {
  id: string;
  name: string;
  description: string;
  /** How many items are in it, also those that this person may not see. */
  all: number;
}

interface Props {
  category: Category;
  onChanged: () => void;
  onDeleted: () => void;
}

/** The name and deleting, for whoever may do that. */
export function CategoryMenu({ category, onChanged, onDeleted }: Props) {
  const text = useWords(categoryWords);
  const own = useWords(words);
  const { may } = useUser();
  const { number } = useLanguage();
  const { busy, run, problem, clear } = useTask();
  const [open, setOpen] = useState<'edit' | 'delete'>();
  const { id, all } = category;
  const name = isolate(category.name);
  const onClose = () => setOpen(undefined);
  const items: MenuItem[] = [];
  if (may('categories.edit')) {
    items.push({ label: text.edit, icon: PencilSimpleIcon, onSelect: () => setOpen('edit') });
  }
  if (may('categories.delete')) {
    if (items.length) {
      items.push('divider');
    }
    const onSelect = () => {
      clear();
      setOpen('delete');
    };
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
      {open === 'edit' && (
        <CategoryDialog
          category={category}
          onClose={onClose}
          onDone={() => {
            toast({ title: own.saved });
            onClose();
            onChanged();
          }}
        />
      )}
      {open === 'delete' && (
        <DeleteDialog
          open
          busy={busy}
          onClose={onClose}
          title={own.deleteQuestion(name)}
          deleteLabel={text.delete}
          onDelete={async () => {
            if (await run(() => api(`/categories/${id}`, { method: 'DELETE' }))) {
              toast({ title: own.deleted(name) });
              onDeleted();
            }
          }}
        >
          {problem ? (
            <span className="text-danger">{problem}</span>
          ) : (
            text.deleteText(all, number(all))
          )}
        </DeleteDialog>
      )}
    </>
  );
}

/** Asks for the name and what it is for, of a new category or of this one. */
export function CategoryDialog({
  category,
  onClose,
  onDone,
}: {
  category?: Category;
  onClose: () => void;
  onDone: (id: string, name: string) => void;
}) {
  const text = useWords(categoryWords);
  const own = useWords(words);
  const [name, setName] = useState(category?.name ?? '');
  const [description, setDescription] = useState(category?.description ?? '');
  const { busy, run, problem } = useTask();
  const save = () =>
    run(async () => {
      const { id } = await api<{ id: string }>(`/categories${category ? `/${category.id}` : ''}`, {
        method: category ? 'PATCH' : 'POST',
        json: { name, description },
      });
      onDone(id, name.trim());
    });
  const shared = { height: 44 as const, autoComplete: 'off' };
  return (
    <Dialog
      large
      open
      onClose={onClose}
      onSubmit={save}
      title={category ? text.edit : text.newCategory}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{category ? text.save : text.make}</Button>
        </>
      }
    >
      <Field
        {...shared}
        label={text.name}
        error={problem}
        maxLength={100}
        autoFocus
        required
        value={name}
        onChange={({ target }) => setName(target.value)}
      />
      <Field
        {...shared}
        label={text.description}
        hint={text.descriptionHint}
        maxLength={500}
        value={description}
        onChange={({ target }) => setDescription(target.value)}
      />
    </Dialog>
  );
}
