import { DotsThreeIcon, PencilSimpleIcon, TrashIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  DeleteDialog,
  Dialog,
  Field,
  IconButton,
  Menu,
  toast,
  useWords,
  type MenuItem,
} from '@vocator/ui-kit';

import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { CategoryField } from './category-field.tsx';
import { patternWords } from './words.ts';

interface Named {
  id: string;
  name: string;
}

/** What has a synced pattern. */
export interface Uses {
  /** `draft` is whether the draft has it, and `version` the number of the newest version with it. */
  emails: (Named & { draft: boolean; version: number | null })[];
  /** `published` is whether visitors get it now. */
  pages: (Named & { published: boolean })[];
  templates: Named[];
  patterns: Named[];
}

interface Props {
  pattern: Named & { category: string; synced: boolean };
  onRenamed: () => void;
  onDeleted: () => void;
}

/** The name, the category and deleting, for whoever may do that. */
export function PatternMenu({ pattern, onRenamed, onDeleted }: Props) {
  const text = useWords(patternWords);
  const own = useWords(words);
  const { may } = useUser();
  const [open, setOpen] = useState<'rename' | 'delete'>();
  const items: MenuItem[] = [];
  if (may('patterns.edit')) {
    items.push({
      ...{ label: text.rename, icon: PencilSimpleIcon },
      onSelect: () => setOpen('rename'),
    });
  }
  if (may('patterns.delete')) {
    if (items.length) {
      items.push('divider');
    }
    const onSelect = () => setOpen('delete');
    items.push({ label: own.delete, icon: TrashIcon, danger: true, onSelect });
  }
  if (!items.length) {
    return null;
  }
  const { name } = pattern;
  const onClose = () => setOpen(undefined);
  return (
    <>
      <Menu
        align="end"
        items={items}
        trigger={(open) => <IconButton {...open} icon={DotsThreeIcon} label={own.moreFor(name)} />}
      />
      {open === 'rename' && (
        <Rename
          pattern={pattern}
          onClose={onClose}
          onDone={() => {
            onClose();
            onRenamed();
          }}
        />
      )}
      {open === 'delete' && <Delete {...{ pattern, onClose, onDeleted }} />}
    </>
  );
}

function Rename({
  pattern,
  onClose,
  onDone,
}: {
  pattern: Props['pattern'];
  onClose: () => void;
  onDone: () => void;
}) {
  const text = useWords(patternWords);
  const own = useWords(words);
  const [name, setName] = useState(pattern.name);
  const [category, setCategory] = useState(pattern.category);
  const { busy, run, problem } = useTask();
  const save = () =>
    run(async () => {
      await api(`/patterns/${pattern.id}/name`, { method: 'PUT', json: { name, category } });
      const isRenamed = name.trim() !== pattern.name;
      toast({ title: isRenamed ? text.renamed(name.trim()) : text.saved });
      onDone();
    });
  return (
    <Dialog
      large
      open
      onClose={onClose}
      onSubmit={save}
      title={text.rename}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{text.save}</Button>
        </>
      }
    >
      <Field
        label={text.name}
        error={problem}
        autoComplete="off"
        height={44}
        maxLength={200}
        autoFocus
        required
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <CategoryField value={category} onChange={setCategory} />
    </Dialog>
  );
}

/** Shows what has the pattern before someone deletes it. */
function Delete({
  pattern,
  onClose,
  onDeleted,
}: Pick<Props, 'pattern' | 'onDeleted'> & { onClose: () => void }) {
  const text = useWords(patternWords);
  const own = useWords(words);
  const uses = useApi<Uses>(`/patterns/${pattern.id}/uses`);
  const { busy, run, problem } = useTask();
  const { id, name, synced } = pattern;
  async function remove() {
    if (!(await run(() => api(`/patterns/${id}`, { method: 'DELETE' })))) {
      return;
    }
    toast({ title: own.deleted(name) });
    onDeleted();
  }
  const title = own.deleteQuestion(name);
  if (synced && !uses.data) {
    const close = <Button onClick={onClose}>{own.cancel}</Button>;
    return (
      <Dialog open onClose={onClose} title={title} actions={close}>
        <Content {...uses} kind="form">
          {() => null}
        </Content>
      </Dialog>
    );
  }
  const { emails = [], pages = [], templates = [], patterns = [] } = uses.data ?? {};
  const names = [
    ...emails.map(({ id, name }) => ({ id, name: isolate(name) })),
    ...pages.map(({ id, name }) => ({ id, name: text.inPage(isolate(name)) })),
    ...templates.map(({ id, name }) => ({ id, name: text.inTemplate(isolate(name)) })),
    ...patterns.map(({ id, name }) => ({ id, name: text.inPattern(isolate(name)) })),
  ];
  return (
    <DeleteDialog
      open
      busy={busy}
      onClose={onClose}
      onDelete={remove}
      title={title}
      deleteLabel={text.deletePattern}
    >
      {problem ? (
        <span className="text-danger">{problem}</span>
      ) : !synced ? (
        text.deleteNormal
      ) : names.length ? (
        <>
          {text.deleteUsed}
          <Names names={names} />
        </>
      ) : (
        text.deleteUnused
      )}
    </DeleteDialog>
  );
}

/** A name can have another direction than the sentence. */
const isolate = (name: string) => `\u2068${name}\u2069`;

/** A list that scrolls when it is long. In a dialog, the text around it can be a paragraph. */
export function Names({ names }: { names: Named[] }) {
  return (
    <span
      role="list"
      tabIndex={names.length > 6 ? 0 : undefined}
      className="mt-2 block max-h-48 overflow-y-auto text-text"
    >
      {names.map(({ id, name }) => (
        <span key={id} role="listitem" className="block py-0.5 wrap-anywhere">
          {name}
        </span>
      ))}
    </span>
  );
}
