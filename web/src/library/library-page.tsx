import {
  CopyIcon,
  DotsThreeIcon,
  EyeIcon,
  EyeSlashIcon,
  ImagesIcon,
  MapPinIcon,
  PencilSimpleIcon,
  TrashIcon,
  UploadSimpleIcon,
} from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';

import { useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  cx,
  Dialog,
  Empty,
  IconButton,
  List,
  ListItem,
  Menu,
  Page,
  Pages,
  SearchField,
  SelectField,
  Status,
  Table,
  toast,
  useLanguage,
  useWords,
  type MenuItem,
} from '@vocator/ui-kit';

import type { MediaUses } from '../../../server/src/media-uses.ts';
import { filesPerPage } from '../../../server/src/picture-limits.ts';
import { BinMenu } from '../bin/bin-menu.tsx';
import { readPage, useListAddress } from '../list-address.ts';
import type { FileList, LibraryFile } from '../pictures/use-upload.ts';
import { useNewest } from '../use-newest.ts';
import { usePhone } from '../use-phone.ts';
import { useWhen } from '../when.ts';
import { words } from '../words.ts';
import { DeleteFile, EditFile, HideFile, UploadDialog } from './file-dialogs.tsx';
import { FileLink, isolate, Preview, useCopyAddress, useSize } from './file-parts.tsx';
import { mayAddFiles } from './may.ts';
import { Uses } from './uses.tsx';
import { libraryWords } from './words.ts';

const kinds = ['picture', 'pdf'] as const;
interface Asked {
  what: 'edit' | 'hide' | 'delete';
  file: LibraryFile;
}

/** All pictures and PDFs, with everything that someone can do with them. */
export function LibraryPage() {
  const text = useWords(libraryWords);
  const own = useWords(words);
  const { direction, number } = useLanguage();
  const phone = usePhone();
  const when = useWhen();
  const sizeOf = useSize();
  const me = useUser();
  const mayAdd = mayAddFiles(me);
  const mayDelete = me.may('emails.delete');
  const { values, words: search, typed, type, change } = useListAddress();
  const page = readPage(values);
  const kind = kinds.find((kind) => kind === values.get('kind'));
  const opened = values.get('file');
  const query = new URLSearchParams({ search, page: String(page), ...(kind && { kind }) });
  const found = useApi<FileList>(`/files?${query}`);
  const { data } = found;
  const isCurrent = found.state === 'ready';
  const [uploading, setUploading] = useState(false);
  const [asked, setAsked] = useState<Asked>();
  const { copy, dialog } = useCopyAddress();
  const list = useRef<HTMLDivElement>(null);
  const total = data?.total;
  const nothingYet = total === 0 && !search && !kind;
  const siteOf = () => (data?.publicUrl ?? location.origin).replace(/\/+$/, '');
  const open = (id?: string) => change({ file: id });

  // The last page can be gone after deleting, or in an old link.
  const lastPage = data && Math.max(1, Math.ceil(data.total / filesPerPage));
  const goTo = useNewest(change);
  useEffect(() => {
    if (isCurrent && lastPage && page > lastPage) {
      goTo.current({ page: lastPage > 1 ? String(lastPage) : undefined }, { replace: true });
    }
  }, [isCurrent, lastPage, page, goTo]);

  const done = () => {
    setAsked(undefined);
    found.reload();
  };
  const upload = mayAdd && (
    <Button icon={UploadSimpleIcon} aria-label={text.upload} onClick={() => setUploading(true)}>
      {/* On a small phone it does not fit next to the title in Dutch. */}
      <span className={cx(!nothingYet && 'max-[399px]:hidden')}>{text.upload}</span>
    </Button>
  );
  const menu = (file: LibraryFile) => {
    const ask = (what: Asked['what']) => () => setAsked({ what, file });
    const items: MenuItem[] = [
      { label: text.copyAddress, icon: CopyIcon, onSelect: () => void copy(siteOf() + file.path) },
      { label: text.uses, icon: MapPinIcon, onSelect: () => open(file.id) },
    ];
    if (mayAdd) {
      items.unshift({ label: text.edit, icon: PencilSimpleIcon, onSelect: ask('edit') });
      items.push({
        label: file.hidden ? text.show : text.hide,
        icon: file.hidden ? EyeIcon : EyeSlashIcon,
        onSelect: ask('hide'),
      });
    }
    if (mayDelete) {
      items.push('divider');
      items.push({ label: own.delete, icon: TrashIcon, danger: true, onSelect: ask('delete') });
    }
    return (
      <Menu
        align="end"
        items={items}
        trigger={(open) => (
          <IconButton {...open} icon={DotsThreeIcon} label={own.moreFor(file.name)} />
        )}
      />
    );
  };
  const nameOf = (file: LibraryFile) => (
    <button
      type="button"
      onClick={() => open(file.id)}
      className="max-w-full cursor-pointer text-start text-[15px] font-semibold wrap-anywhere underline-offset-3 hover:underline"
    >
      <bdi>{file.name}</bdi>
    </button>
  );
  const altOf = ({ alt, type }: LibraryFile) =>
    type !== 'pdf' && (
      <span className="block text-small wrap-anywhere text-text-muted">
        <bdi>{alt || text.noAlt}</bdi>
      </span>
    );
  const hiddenOf = ({ hidden }: LibraryFile) =>
    hidden && (
      <Status tone="quiet" icon={EyeSlashIcon}>
        {text.hidden}
      </Status>
    );
  const kindOf = ({ type }: LibraryFile) =>
    type === 'pdf' ? 'PDF' : `${text.picture}, ${type.toUpperCase()}`;

  return (
    <Page
      title={text.title}
      // The line is there from the start, so the list does not move when the number comes in.
      intro={
        nothingYet ? undefined : total === undefined ? '\u00a0' : text.count(total, number(total))
      }
      actions={
        <>
          {mayDelete && <BinMenu kind="file" />}
          {!nothingYet && upload}
        </>
      }
    >
      {!nothingYet && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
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
              options={(['all', ...kinds] as const).map((value) => ({
                value,
                label: text.kinds[value],
              }))}
              value={kind ?? 'all'}
              onChange={(kind) =>
                change({ kind: kind === 'all' ? undefined : kind, page: undefined })
              }
            />
          </div>
          <span role="status" className="sr-only">
            {(search || kind) &&
              isCurrent &&
              total !== undefined &&
              text.found(total, number(total))}
          </span>
        </div>
      )}
      <div ref={list} tabIndex={-1} className="outline-none">
        <Content
          {...found}
          {...(nothingYet && { state: 'empty' })}
          empty={
            <Empty dot icon={ImagesIcon} title={text.none} action={upload}>
              {mayAdd ? text.noneText : text.noneMayNot}
            </Empty>
          }
        >
          {({ files, total }) => (
            <div className="flex flex-col gap-4">
              {!files.length ? (
                <Empty icon={ImagesIcon} title={text.notFound}>
                  {text.notFoundText}
                </Empty>
              ) : phone ? (
                <List>
                  {files.map((file) => (
                    <ListItem
                      key={file.id}
                      before={<Preview file={file} className="size-14" />}
                      title={nameOf(file)}
                      detail={
                        // Also with "PDF" as its first word, it starts at the same side as the name.
                        <span dir={direction} className="block">
                          {altOf(file)}
                          <span className="block">
                            {kindOf(file)}, <bdi>{sizeOf(file.size)}</bdi>
                          </span>
                          <FileLink path={file.path} />
                          {hiddenOf(file)}
                        </span>
                      }
                      after={menu(file)}
                    />
                  ))}
                </List>
              ) : (
                <Table
                  roomy
                  label={text.title}
                  rows={files}
                  rowId={({ id }) => id}
                  rowLabel={({ name }) => name}
                  columns={[
                    {
                      ...{ id: 'name', title: text.name, width: '34%' },
                      cell: (file) => (
                        <span className="flex items-center gap-3">
                          <Preview file={file} className="size-14" />
                          <span className="min-w-0">
                            {nameOf(file)}
                            {altOf(file)}
                          </span>
                        </span>
                      ),
                    },
                    {
                      ...{ id: 'address', title: text.address, width: '28%' },
                      cell: (file) => (
                        <>
                          <FileLink path={file.path} />
                          {hiddenOf(file)}
                        </>
                      ),
                    },
                    { ...{ id: 'kind', title: text.kind, width: '13%' }, cell: kindOf },
                    {
                      ...{ id: 'size', title: text.size, width: '9%' },
                      cell: ({ size }) => <bdi>{sizeOf(size)}</bdi>,
                    },
                    {
                      ...{ id: 'added', title: text.added, width: '10%' },
                      cell: ({ createdAt }) => (
                        <span className="text-text-muted">{when.moment(createdAt, true)}</span>
                      ),
                    },
                    {
                      ...{ id: 'more', title: own.actions, hideTitle: true, width: '6%' },
                      cell: menu,
                    },
                  ]}
                />
              )}
              {total > filesPerPage && (
                <Pages
                  {...{ page, total }}
                  pageSize={filesPerPage}
                  onPage={(page) => change({ page: page > 1 ? String(page) : undefined })}
                />
              )}
            </div>
          )}
        </Content>
      </div>
      {opened && (
        <OpenFile
          key={opened}
          id={opened}
          onClose={() => open()}
          onCopy={(path) => void copy(siteOf() + path)}
        />
      )}
      {uploading && (
        <UploadDialog
          onClose={() => setUploading(false)}
          onDone={(file) => {
            setUploading(false);
            toast({ title: text.uploaded(isolate(file.name)) });
            // The newest is on top of the first page.
            change({ page: undefined }, { replace: true });
            found.reload();
          }}
        />
      )}
      {asked?.what === 'edit' && (
        <EditFile
          file={asked.file}
          onClose={() => setAsked(undefined)}
          onDone={({ name }) => {
            toast({ title: text.saved(isolate(name)) });
            done();
          }}
        />
      )}
      {asked?.what === 'hide' && (
        <HideFile file={asked.file} onClose={() => setAsked(undefined)} onDone={done} />
      )}
      {asked?.what === 'delete' && (
        <DeleteFile
          file={asked.file}
          onClose={() => setAsked(undefined)}
          onDone={() => {
            toast({ title: own.deleted(isolate(asked.file.name)) });
            done();
            // The menu that opened the question is gone with the file.
            setTimeout(() => list.current?.focus({ preventScroll: true }));
          }}
        />
      )}
      {dialog}
    </Page>
  );
}

/** One file, with everything that has it. It has an address of its own, for a link from the search. */
function OpenFile({
  id,
  onClose,
  onCopy,
}: {
  id: string;
  onClose: () => void;
  onCopy: (path: string) => void;
}) {
  const text = useWords(libraryWords);
  const own = useWords(words);
  const { number } = useLanguage();
  const when = useWhen();
  const sizeOf = useSize();
  const file = useApi<LibraryFile>(`/files/${encodeURIComponent(id)}`);
  const isGone = file.state === 'failed';
  return (
    <Dialog
      width="medium"
      open
      onClose={onClose}
      title={isGone ? text.notHere : (file.data?.name ?? text.title)}
      intro={isGone && text.notHereText}
      actions={
        <>
          {file.data && (
            <Button
              type="button"
              kind="second"
              icon={CopyIcon}
              onClick={() => file.data && onCopy(file.data.path)}
            >
              {text.copyAddress}
            </Button>
          )}
          <Button type="button" onClick={onClose}>
            {own.close}
          </Button>
        </>
      }
    >
      {!isGone && (
        <Content {...file} kind="text">
          {(file) => (
            <div className="flex flex-col gap-4">
              <Preview file={file} className="h-48 w-full p-2" />
              <div className="flex flex-col gap-1">
                <FileLink path={file.path} />
                <p className="flex flex-wrap gap-x-3 text-small text-text-muted">
                  {file.width !== null && file.height !== null && (
                    <bdi dir="ltr">
                      {number(file.width)} × {number(file.height)} px
                    </bdi>
                  )}
                  <bdi>{sizeOf(file.size)}</bdi>
                  <span>{when.moment(file.createdAt)}</span>
                  {file.hidden && <span>{text.hidden}</span>}
                </p>
                {file.type !== 'pdf' && (
                  <p className="wrap-anywhere">
                    <bdi>{file.alt || text.noAlt}</bdi>
                  </p>
                )}
              </div>
              <WhereUsed id={file.id} />
            </div>
          )}
        </Content>
      )}
    </Dialog>
  );
}

function WhereUsed({ id }: { id: string }) {
  const text = useWords(libraryWords);
  const uses = useApi<MediaUses>(`/files/${id}/uses`);
  return (
    <section className="flex flex-col gap-2">
      <h3 className="font-semibold">{text.uses}</h3>
      <Content {...uses} kind="text">
        {(uses) => <Uses uses={uses} />}
      </Content>
    </section>
  );
}
