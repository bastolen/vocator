import { CheckIcon, ImagesIcon, MagnifyingGlassIcon } from '@phosphor-icons/react';
import { useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  cx,
  Dialog,
  Empty,
  FileField,
  Glyph,
  Pages,
  SearchField,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { filesPerPage } from '../../../server/src/picture-limits.ts';
import { DeleteFile, EditFile } from '../library/file-dialogs.tsx';
import { isolate, useSize } from '../library/file-parts.tsx';
import { mayAddFiles } from '../library/may.ts';
import { useWhen } from '../when.ts';
import { words } from '../words.ts';
import { accept, useUpload, type FileList, type LibraryFile } from './use-upload.ts';
import { pictureWords } from './words.ts';

/** Shows every picture, to choose one of them. Someone can also add, change and delete them here. */
export function PictureDialog({
  onClose,
  onChoose,
}: {
  onClose: () => void;
  onChoose: (picture: LibraryFile) => void;
}) {
  const text = useWords(pictureWords);
  const own = useWords(words);
  const me = useUser();
  const mayAdd = mayAddFiles(me);
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<LibraryFile>();
  const [news, setNews] = useState('');
  const [open, setOpen] = useState<'edit' | 'delete'>();
  const searchField = useRef<HTMLInputElement>(null);
  const list = useApi<FileList>(
    `/files?kind=picture&page=${page}&search=${encodeURIComponent(search)}`,
  );
  const { progress, upload, problem } = useUpload((picture) => {
    setTyped('');
    setSearch('');
    setPage(1);
    setSelected(picture);
    setNews(text.added(isolate(picture.name)));
    list.reload();
  });

  useEffect(() => {
    if (typed === search) {
      return;
    }
    // Not after every letter.
    const timer = setTimeout(() => {
      setSearch(typed);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [typed, search]);

  // The last page can be gone after deleting.
  const total = list.data?.total ?? 0;
  const lastPage = Math.max(1, Math.ceil(total / filesPerPage));
  if (list.data && page > lastPage) {
    setPage(lastPage);
  }

  return (
    <>
      <Dialog
        large
        open
        width="wide"
        onClose={onClose}
        title={text.choose}
        actions={
          <>
            <Button type="button" kind="second" onClick={onClose}>
              {own.cancel}
            </Button>
            <Button
              type="button"
              disabled={!selected}
              onClick={() => selected && onChoose(selected)}
            >
              {text.use}
            </Button>
          </>
        }
      >
        {mayAdd && (
          <FileField
            label={text.upload}
            hint={text.hint}
            error={problem}
            accept={accept}
            progress={progress}
            onFile={upload}
          />
        )}
        <p role="status" className="sr-only">
          {news}
        </p>
        <SearchField
          ref={searchField}
          label={text.search}
          maxLength={200}
          value={typed}
          onChange={({ target }) => setTyped(target.value)}
        />
        <Content {...list}>
          {({ files, total }) =>
            total === 0 ? (
              search ? (
                <Empty icon={MagnifyingGlassIcon} title={text.notFound}>
                  {text.notFoundText}
                </Empty>
              ) : (
                <Empty icon={ImagesIcon} title={text.none}>
                  {mayAdd ? text.noneText : text.noneMayNot}
                </Empty>
              )
            ) : (
              <div className="flex flex-col gap-4">
                <Grid
                  pictures={files}
                  selected={selected?.id}
                  onSelect={setSelected}
                  onChoose={onChoose}
                />
                {total > filesPerPage && (
                  <Pages page={page} pageSize={filesPerPage} total={total} onPage={setPage} />
                )}
              </div>
            )
          }
        </Content>
        {selected && (
          <Selected
            picture={selected}
            onEdit={mayAdd ? () => setOpen('edit') : undefined}
            onDelete={me.may('emails.delete') ? () => setOpen('delete') : undefined}
          />
        )}
      </Dialog>
      {selected && open === 'edit' && (
        <EditFile
          file={selected}
          onClose={() => setOpen(undefined)}
          onDone={(change) => {
            setOpen(undefined);
            setSelected({ ...selected, ...change });
            list.reload();
          }}
        />
      )}
      {selected && open === 'delete' && (
        <DeleteFile
          file={selected}
          onClose={() => setOpen(undefined)}
          onDone={() => {
            flushSync(() => {
              setOpen(undefined);
              setSelected(undefined);
              setNews(own.deleted(isolate(selected.name)));
              list.reload();
            });
            // The button that opened the question is gone with the picture.
            searchField.current?.focus();
          }}
        />
      )}
    </>
  );
}

/** Radio buttons, so the arrow keys go through the pictures and Tab goes past them. */
function Grid({
  pictures,
  selected,
  onSelect,
  onChoose,
}: {
  pictures: LibraryFile[];
  selected: string | undefined;
  onSelect: (picture: LibraryFile) => void;
  onChoose: (picture: LibraryFile) => void;
}) {
  const text = useWords(pictureWords);
  const name = useId();
  return (
    <fieldset className="min-w-0">
      <legend className="sr-only">{text.pictures}</legend>
      <div className="-m-1 grid max-h-[max(34dvh,220px)] grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-3 overflow-y-auto p-1">
        {pictures.map((picture) => (
          <label
            key={picture.id}
            onDoubleClick={() => onChoose(picture)}
            className={cx(
              'relative flex min-w-0 cursor-pointer flex-col gap-1.5 rounded-card p-2 has-focus-visible:outline-2 has-focus-visible:outline-action',
              picture.id === selected
                ? 'bg-selected shadow-[inset_0_0_0_2px_var(--color-action)]'
                : 'shadow-[inset_0_0_0_1px_var(--color-control-border)] hover:bg-surface-tint',
            )}
          >
            <input
              type="radio"
              name={name}
              checked={picture.id === selected}
              onChange={() => onSelect(picture)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') {
                  return;
                }
                // Otherwise it also presses the button that gets the focus back.
                event.preventDefault();
                onChoose(picture);
              }}
              className="sr-only"
            />
            <span className="grid h-24 place-items-center overflow-hidden rounded-control bg-surface-strong">
              <img
                src={picture.path}
                alt=""
                loading="lazy"
                className="max-h-24 max-w-full object-contain"
              />
            </span>
            <span className="truncate text-small">
              <bdi>{picture.name}</bdi>
            </span>
            {picture.id === selected && (
              <span className="absolute end-3 top-3 grid size-5 place-items-center rounded-tag bg-action text-on-action">
                <Glyph icon={CheckIcon} size={12} />
              </span>
            )}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Selected({
  picture,
  onEdit,
  onDelete,
}: {
  picture: LibraryFile;
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  const text = useWords(pictureWords);
  const own = useWords(words);
  const { number } = useLanguage();
  const when = useWhen();
  const sizeOf = useSize();
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-card bg-surface-tint px-4 py-3">
      <div className="min-w-0 grow">
        <p className="truncate font-semibold">
          <bdi>{picture.name}</bdi>
        </p>
        <p className="flex flex-wrap gap-x-3 text-small text-text-muted">
          <bdi dir="ltr">{text.size(number(picture.width ?? 0), number(picture.height ?? 0))}</bdi>
          <bdi>{sizeOf(picture.size)}</bdi>
          <span>{when.moment(picture.createdAt)}</span>
        </p>
      </div>
      <div className="flex gap-2">
        {onEdit && (
          <Button type="button" kind="second" size="small" className="max-sm:h-11" onClick={onEdit}>
            {text.edit}
          </Button>
        )}
        {onDelete && (
          <Button
            type="button"
            kind="quiet"
            size="small"
            className="max-sm:h-11"
            onClick={onDelete}
          >
            {own.delete}
          </Button>
        )}
      </div>
    </div>
  );
}
