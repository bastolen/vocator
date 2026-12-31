import { TrashIcon } from '@phosphor-icons/react';
import { useRef, useState } from 'react';

import { api, useApi } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  DeleteDialog,
  Dialog,
  Empty,
  List,
  ListItem,
  Notice,
  Page,
  Pages,
  SearchField,
  SelectField,
  Table,
  TextLink,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import type { BinAnswer } from '../../../server/src/bin.ts';
import { emailWords } from '../emails/words.ts';
import { readPage, useListAddress } from '../list-address.ts';
import { SettingsPage } from '../settings/settings-pages.tsx';
import { usePhone } from '../use-phone.ts';
import { useQuickTask, useTask } from '../use-task.ts';
import { useWhen } from '../when.ts';
import { words } from '../words.ts';
import { useMaySeeBin } from './kinds.ts';
import { binWords } from './words.ts';

type Item = BinAnswer['items'][number];

/** Isolated, so a name in another direction does not turn the sentence around it. */
const isolate = (name: string) => `\u2068${name}\u2069`;
const pathOf = ({ kind, id }: Item) => `/bin/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`;

/** What people deleted, to restore it or to delete it for good. */
export function BinPage() {
  const own = useWords(words);
  return useMaySeeBin() ? <Bin /> : <Page title={own.noPage} back="/settings" />;
}

function Bin() {
  const text = useWords(binWords);
  const own = useWords(words);
  const { by, someone } = useWords(emailWords);
  const { number, language } = useLanguage();
  const phone = usePhone();
  const when = useWhen();
  const quickly = useQuickTask();
  const { values, words: search, typed, type, change } = useListAddress();
  const page = readPage(values);
  const kind = values.get('kind') ?? undefined;
  const query = new URLSearchParams({ search, page: String(page), ...(kind && { kind }) });
  const answer = useApi<BinAnswer>(`/bin?${query}`);
  const [erasing, setErasing] = useState<Item>();
  /** One that comes back in another way than it was, so someone has to know that first. */
  const [asked, setAsked] = useState<Item>();
  const count = useRef<HTMLParagraphElement>(null);

  const titleOf = (id: string) => {
    const ofPlugin = answer.data?.kinds.find((one) => one.id === id);
    return text.kinds[id]?.title ?? ofPlugin?.titles?.[language] ?? ofPlugin?.title ?? id;
  };
  const deletedBy = ({ deletedAt, userName, app }: Item) =>
    by(
      when.moment(deletedAt, phone),
      userName ? isolate(userName) : app ? own.theApp(isolate(app)) : someone,
    );
  function gone() {
    // The line with the button goes away, so the keyboard waits here, after the dialog closed.
    setTimeout(() => count.current?.focus());
    if (answer.data?.items.length === 1 && page > 1) {
      change({ page: page > 2 ? String(page - 1) : undefined }, { replace: true });
    } else {
      answer.reload();
    }
  }
  async function restore(item: Item, warned = false) {
    const { name } = await api<{ name: string }>(`${pathOf(item)}/restore`, { json: { warned } });
    toast({
      title: text.restored(isolate(item.name)),
      ...(name !== item.name && { detail: text.renamed(isolate(name)) }),
    });
    gone();
  }
  const buttons = (item: Item) => (
    <span className="flex flex-wrap gap-2 sm:justify-end">
      <Button
        kind="second"
        aria-label={`${text.restore}: ${item.name}`}
        onClick={() => (item.warning ? setAsked(item) : void quickly(() => restore(item)))}
      >
        {text.restore}
      </Button>
      <Button
        kind="second"
        aria-label={`${text.erase}: ${item.name}`}
        onClick={() => setErasing(item)}
      >
        {text.erase}
      </Button>
    </span>
  );
  const isFiltered = Boolean(search || kind);

  return (
    <SettingsPage of="bin" intro={text.intro(number(answer.data?.daysToRestore ?? 30))}>
      <Content {...answer}>
        {({ items, total, pageSize, daysToRestore, kinds }) => (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <SearchField
                label={text.search}
                maxLength={200}
                className="max-sm:w-full"
                value={typed}
                onChange={({ target }) => type(target.value)}
              />
              <div className="w-60 max-w-full max-sm:w-full">
                <SelectField
                  hideLabel
                  label={text.kind}
                  options={[
                    { value: '', label: text.allKinds },
                    ...kinds.map(({ id }) => ({ value: id, label: titleOf(id) })),
                  ]}
                  value={kind ?? ''}
                  onChange={(kind) => change({ kind: kind || undefined, page: undefined })}
                />
              </div>
              <p ref={count} tabIndex={-1} role="status" className="text-small text-text-muted">
                {text.found(total, number(total))}
              </p>
            </div>
            {!items.length ? (
              <Empty icon={TrashIcon} title={isFiltered ? text.notFound : text.empty}>
                {isFiltered ? text.notFoundText : text.emptyText(number(daysToRestore))}
              </Empty>
            ) : phone ? (
              <List>
                {items.map((item) => (
                  <ListItem
                    key={`${item.kind} ${item.id}`}
                    title={item.name}
                    detail={
                      <>
                        <About item={item} />
                        <span className="block">{titleOf(item.kind)}</span>
                        <span className="block">{deletedBy(item)}</span>
                        <span className="mb-2 block">
                          {text.days(item.daysLeft, number(item.daysLeft))}
                        </span>
                        {buttons(item)}
                      </>
                    }
                  />
                ))}
              </List>
            ) : (
              <Table
                roomy
                label={text.title}
                rows={items}
                rowId={({ kind, id }) => `${kind} ${id}`}
                rowLabel={({ name }) => name}
                columns={[
                  {
                    ...{ id: 'name', title: text.name, width: '22%' },
                    cell: (item) => (
                      <>
                        <bdi className="text-[15px] wrap-anywhere">{item.name}</bdi>
                        <About item={item} />
                      </>
                    ),
                  },
                  {
                    ...{ id: 'kind', title: text.kind, width: '12%' },
                    cell: ({ kind }) => titleOf(kind),
                  },
                  {
                    ...{ id: 'deleted', title: text.deleted, width: '18%' },
                    cell: (item) => <span className="text-text-muted">{deletedBy(item)}</span>,
                  },
                  {
                    ...{ id: 'left', title: text.left, width: '12%' },
                    cell: ({ daysLeft }) => text.days(daysLeft, number(daysLeft)),
                  },
                  {
                    ...{ id: 'actions', title: own.actions, hideTitle: true, width: '36%' },
                    cell: buttons,
                  },
                ]}
              />
            )}
            {total > pageSize && (
              <Pages
                {...{ page, pageSize, total }}
                onPage={(page) => change({ page: page > 1 ? String(page) : undefined })}
              />
            )}
          </div>
        )}
      </Content>
      {asked?.warning && (
        <AskAddress
          item={asked}
          address={asked.warning.address}
          onClose={() => setAsked(undefined)}
          onRestore={async () => {
            await restore(asked, true);
            setAsked(undefined);
          }}
        />
      )}
      {erasing && (
        <Erase
          item={erasing}
          onClose={() => setErasing(undefined)}
          onErased={() => {
            setErasing(undefined);
            gone();
          }}
        />
      )}
    </SettingsPage>
  );
}

/** What a file says to someone who does not see it, and where to look at it. */
function About({ item: { kind, name, about } }: { item: Item }) {
  const text = useWords(binWords);
  if (!about) {
    return null;
  }
  return (
    <span className="block text-small wrap-anywhere text-text-muted">
      {(about.detail || kind === 'file') && (
        <bdi className="block">{about.detail || text.noAlt}</bdi>
      )}
      {about.path && (
        <TextLink
          to={about.path}
          reloadDocument
          target="_blank"
          rel="noreferrer"
          aria-label={`${text.look}: ${name}, ${text.newTab}`}
        >
          {text.look}
        </TextLink>
      )}
    </span>
  );
}

function AskAddress({
  item,
  address,
  onClose,
  onRestore,
}: {
  item: Item;
  address: string;
  onClose: () => void;
  onRestore: () => Promise<void>;
}) {
  const text = useWords(binWords);
  const own = useWords(words);
  const { busy, run, problem } = useTask();
  return (
    <Dialog
      open
      onClose={onClose}
      onSubmit={() => run(onRestore)}
      title={text.addressQuestion(isolate(item.name))}
      intro={
        item.kind === 'file'
          ? text.fileTaken(isolate(`/media/${address}`))
          : text.addressTaken(isolate(`/${address}`))
      }
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{text.restore}</Button>
        </>
      }
    >
      {problem && <Notice tone="bad" title={problem} />}
    </Dialog>
  );
}

function Erase({
  item,
  onClose,
  onErased,
}: {
  item: Item;
  onClose: () => void;
  onErased: () => void;
}) {
  const text = useWords(binWords);
  const own = useWords(words);
  const { busy, run, problem } = useTask();
  const name = isolate(item.name);
  return (
    <DeleteDialog
      open
      busy={busy}
      onClose={onClose}
      title={text.eraseQuestion(name)}
      deleteLabel={text.erase}
      keepLabel={own.cancel}
      onDelete={async () => {
        if (await run(() => api(pathOf(item), { method: 'DELETE' }))) {
          toast({ title: text.erased(name) });
          onErased();
        }
      }}
    >
      {problem ?? `${text.kinds[item.kind]?.erase ?? text.eraseText} ${text.noUndo}`}
    </DeleteDialog>
  );
}
