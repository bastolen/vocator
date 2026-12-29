import {
  CopyIcon,
  DotsThreeIcon,
  EyeSlashIcon,
  HouseIcon,
  LinkIcon,
  PencilSimpleIcon,
  TrashIcon,
} from '@phosphor-icons/react';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  DeleteDialog,
  Dialog,
  IconButton,
  Menu,
  toast,
  useWords,
  type MenuItem,
} from '@vocator/ui-kit';

import { isolate, Named } from '../forms/form-menu.tsx';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { AddressDialog } from './address.tsx';
import { pageWords } from './words.ts';

type Asked = 'rename' | 'address' | 'copy' | 'home' | 'unpublish' | 'delete';

interface Props {
  page: { id: string; name: string; address: string; isHome: boolean; published: boolean };
  /** For a page that is open: saves what is still on its way, and says whether that worked. */
  beforeCopy?: () => Promise<boolean>;
  /** After another name, address or home page, or when it is offline. */
  onChanged: () => void;
  onDeleted: () => void;
}

/** The name, a copy and deleting, for whoever may do that. */
export function PageMenu({ page, beforeCopy, onChanged, onDeleted }: Props) {
  const text = useWords(pageWords);
  const own = useWords(words);
  const { may } = useUser();
  const navigate = useNavigate();
  const { busy, run, problem, clear } = useTask();
  const [open, setOpen] = useState<Asked>();
  const { id, name, address, isHome, published } = page;
  const items: MenuItem[] = [];
  const start = (what: Asked) => () => {
    clear();
    setOpen(what);
  };
  if (may('pages.edit')) {
    items.push({ label: text.rename, icon: PencilSimpleIcon, onSelect: start('rename') });
    items.push({ label: text.changeAddress, icon: LinkIcon, onSelect: start('address') });
    items.push({ label: text.copy, icon: CopyIcon, onSelect: start('copy') });
    const label = isHome ? text.stopHome : text.makeHome;
    items.push({ label, icon: HouseIcon, onSelect: start('home') });
    if (published) {
      items.push({ label: text.unpublish, icon: EyeSlashIcon, onSelect: start('unpublish') });
    }
  }
  if (may('pages.delete')) {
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
      await api(`/pages/${id}/name`, { method: 'PUT', json: { name } });
      toast({ title: text.renamed(isolate(name.trim())) });
      onClose();
      onChanged();
    });
  const copy = (name: string) =>
    run(async () => {
      if (beforeCopy && !(await beforeCopy())) {
        return onClose();
      }
      const copy = await api<{ id: string }>(`/pages/${id}/copy`, { json: { name } });
      toast({ title: text.copied(isolate(name.trim())) });
      onClose();
      void navigate(`/pages/${copy.id}?tab=editor`);
    });
  const setHome = () =>
    run(async () => {
      await api(`/pages/${id}/home`, { method: 'PUT', json: { isHome: !isHome } });
      toast({ title: isHome ? text.noHome : text.isHome });
      onClose();
      onChanged();
    });
  const unpublish = () =>
    run(async () => {
      await api(`/pages/${id}/unpublish`, { json: {} });
      toast({ title: text.unpublished });
      onClose();
      onChanged();
    });
  async function remove() {
    if (!(await run(() => api(`/pages/${id}`, { method: 'DELETE' })))) {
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
      {open === 'address' && (
        <AddressDialog
          {...{ id, address, published, onClose }}
          onDone={() => {
            onClose();
            onChanged();
          }}
        />
      )}
      {open === 'unpublish' && (
        <Dialog
          open
          onClose={onClose}
          onSubmit={unpublish}
          title={text.unpublishTitle(isolate(name))}
          actions={
            <>
              <Button type="button" kind="second" onClick={onClose}>
                {own.cancel}
              </Button>
              <Button kind="danger" busy={busy}>
                {text.unpublish}
              </Button>
            </>
          }
        >
          <p>{text.unpublishText}</p>
          {problem && <p className="text-danger">{problem}</p>}
        </Dialog>
      )}
      {open === 'home' && <HomeDialog {...{ page, busy, problem, onClose }} onSave={setHome} />}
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
          deleteLabel={text.deletePage}
        >
          {problem ? (
            <span className="text-danger">{problem}</span>
          ) : (
            [text.deleteText, published && text.deleteLive].filter(Boolean).join(' ')
          )}
        </DeleteDialog>
      )}
    </>
  );
}

/**
 * Asks whether visitors get this page on the bare domain, or no longer. Says which one that was.
 */
function HomeDialog({
  page: { name, isHome, published },
  busy,
  problem,
  onClose,
  onSave,
}: {
  page: Props['page'];
  busy: boolean;
  problem?: string;
  onClose: () => void;
  onSave: () => void;
}) {
  const text = useWords(pageWords);
  const own = useWords(words);
  const all = useApi<{ pages: { name: string; isHome: boolean }[]; publicUrl: string }>('/pages');
  const old = all.data?.pages.find(({ isHome }) => isHome);
  const site = `\u2066${all.data?.publicUrl ?? location.origin}\u2069`;
  return (
    <Dialog
      open
      onClose={onClose}
      onSubmit={onSave}
      title={(isHome ? text.stopHomeTitle : text.homeTitle)(isolate(name))}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{isHome ? text.stopHome : text.makeHome}</Button>
        </>
      }
    >
      <p>
        {(isHome
          ? [text.stopHomeText(site)]
          : [
              text.homeText(site),
              !published && text.homeDraft,
              old && text.homeInstead(isolate(old.name)),
            ]
        )
          .filter(Boolean)
          .join(' ')}
      </p>
      {problem && <p className="text-danger">{problem}</p>}
    </Dialog>
  );
}
