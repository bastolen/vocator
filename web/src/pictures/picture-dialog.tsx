import { CheckIcon, ImagesIcon, MagnifyingGlassIcon } from '@phosphor-icons/react';
import { useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  cx,
  DeleteDialog,
  Dialog,
  Empty,
  Field,
  FileField,
  Glyph,
  Pages,
  SearchField,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { picturesPerPage } from '../../../server/src/picture-limits.ts';
import { useTask } from '../use-task.ts';
import { useWhen } from '../when.ts';
import { words } from '../words.ts';
import { accept, useUpload, type Picture } from './use-upload.ts';
import { pictureWords } from './words.ts';

/** Which emails, templates, patterns, forms and landing pages have a picture. */
interface Uses {
  versions: { id: string; name: string; numbers: number[]; inBin?: boolean }[];
  drafts: { id: string; name: string }[];
  templates: { id: string; name: string }[];
  /** `published` is for a synced pattern that emails show with this picture. */
  patterns: { id: string; name: string; published: boolean }[];
  /** `published` is for one that visitors get with this picture. */
  forms: { id: string; name: string; published: boolean; inBin?: boolean }[];
  pages: { id: string; name: string; published: boolean; inBin?: boolean }[];
}

/** Keeps a name from mixing up the direction of the sentence around it, as `<bdi>` does. */
const isolate = (name: string) => `\u2068${name}\u2069`;

/** Shows every picture, to choose one of them. Someone can also add, change and delete them here. */
export function PictureDialog({
  onClose,
  onChoose,
}: {
  onClose: () => void;
  onChoose: (picture: Picture) => void;
}) {
  const text = useWords(pictureWords);
  const own = useWords(words);
  const me = useUser();
  const mayEdit = me.may('emails.edit');
  const mayAdd = mayEdit || me.may('forms.edit') || me.may('pages.edit');
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Picture>();
  const [news, setNews] = useState('');
  const [open, setOpen] = useState<'edit' | 'delete'>();
  const searchField = useRef<HTMLInputElement>(null);
  const list = useApi<{ pictures: Picture[]; total: number }>(
    `/pictures?page=${page}&search=${encodeURIComponent(search)}`,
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
  const lastPage = Math.max(1, Math.ceil(total / picturesPerPage));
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
          {({ pictures, total }) =>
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
                  pictures={pictures}
                  selected={selected?.id}
                  onSelect={setSelected}
                  onChoose={onChoose}
                />
                {total > picturesPerPage && (
                  <Pages page={page} pageSize={picturesPerPage} total={total} onPage={setPage} />
                )}
              </div>
            )
          }
        </Content>
        {selected && (
          <Selected
            picture={selected}
            onEdit={mayEdit ? () => setOpen('edit') : undefined}
            onDelete={me.may('emails.delete') ? () => setOpen('delete') : undefined}
          />
        )}
      </Dialog>
      {selected && open === 'edit' && (
        <EditPicture
          picture={selected}
          onClose={() => setOpen(undefined)}
          onDone={(change) => {
            setOpen(undefined);
            setSelected({ ...selected, ...change });
            list.reload();
          }}
        />
      )}
      {selected && open === 'delete' && (
        <DeletePicture
          picture={selected}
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
  pictures: Picture[];
  selected: string | undefined;
  onSelect: (picture: Picture) => void;
  onChoose: (picture: Picture) => void;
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
  picture: Picture;
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  const text = useWords(pictureWords);
  const own = useWords(words);
  const { number } = useLanguage();
  const when = useWhen();
  const kilobytes = Math.max(1, Math.round(picture.size / 1024));
  const size =
    kilobytes < 1000
      ? number(kilobytes, { style: 'unit', unit: 'kilobyte' })
      : number(kilobytes / 1024, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 1 });
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-card bg-surface-tint px-4 py-3">
      <div className="min-w-0 grow">
        <p className="truncate font-semibold">
          <bdi>{picture.name}</bdi>
        </p>
        <p className="flex flex-wrap gap-x-3 text-small text-text-muted">
          <bdi dir="ltr">{text.size(number(picture.width), number(picture.height))}</bdi>
          <bdi>{size}</bdi>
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

function EditPicture({
  picture,
  onClose,
  onDone,
}: {
  picture: Picture;
  onClose: () => void;
  onDone: (change: Pick<Picture, 'name' | 'alt'>) => void;
}) {
  const text = useWords(pictureWords);
  const own = useWords(words);
  const [name, setName] = useState(picture.name);
  const [alt, setAlt] = useState(picture.alt);
  const [tried, setTried] = useState(false);
  const { busy, run, problem } = useTask();

  async function save() {
    setTried(true);
    const change = { name: name.trim(), alt: alt.trim() };
    if (!change.name) {
      return;
    }
    const saved = await run(() => api(`/pictures/${picture.id}`, { method: 'PUT', json: change }));
    if (saved) {
      onDone(change);
    }
  }

  return (
    <Dialog
      width="medium"
      open
      onClose={onClose}
      onSubmit={save}
      title={text.editPicture}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{own.save}</Button>
        </>
      }
    >
      <Field
        label={own.name}
        hint={text.nameHint}
        error={problem ?? (tried && !name.trim() ? text.nameEmpty : undefined)}
        autoComplete="off"
        maxLength={200}
        value={name}
        onChange={({ target }) => setName(target.value)}
      />
      <Field
        label={text.alt}
        hint={text.startAltHint}
        autoComplete="off"
        maxLength={500}
        value={alt}
        onChange={({ target }) => setAlt(target.value)}
      />
    </Dialog>
  );
}

/** First looks which emails have the picture, because that decides whether it can go. */
function DeletePicture({
  picture,
  onClose,
  onDone,
}: {
  picture: Picture;
  onClose: () => void;
  onDone: () => void;
}) {
  const text = useWords(pictureWords);
  const own = useWords(words);
  const { locale, number } = useLanguage();
  const uses = useApi<Uses>(`/pictures/${picture.id}/uses`);
  const { busy, run, problem } = useTask();
  const list = (names: string[]) => new Intl.ListFormat(locale).format(names);
  const name = isolate(picture.name);

  const live = {
    patterns: uses.data?.patterns.filter(({ published }) => published) ?? [],
    forms: uses.data?.forms.filter(({ published }) => published) ?? [],
    pages: uses.data?.pages.filter(({ published }) => published) ?? [],
  };
  const isLive = Object.values(live).some((some) => some.length);
  if (uses.data && !uses.data.versions.length && !isLive) {
    const namesOf = (uses: { name: string }[]) => list(uses.map(({ name }) => isolate(name)));
    const drafts = namesOf(uses.data.drafts);
    const templates = namesOf(uses.data.templates);
    const patterns = namesOf(uses.data.patterns);
    const forms = namesOf(uses.data.forms);
    const pages = namesOf(uses.data.pages);
    const remove = async () => {
      if (await run(() => api(`/pictures/${picture.id}`, { method: 'DELETE' }))) {
        onDone();
      }
    };
    return (
      <DeleteDialog
        open
        busy={busy}
        onClose={onClose}
        onDelete={remove}
        title={own.deleteQuestion(name)}
        deleteLabel={text.deletePicture}
      >
        {problem ??
          [
            drafts && text.inDrafts(drafts),
            templates && text.inTemplates(templates),
            patterns && text.inPatterns(patterns),
            forms && text.inForms(forms),
            pages && text.inPages(pages),
            text.deleteText,
            text.noUndo,
          ]
            .filter(Boolean)
            .join(' ')}
      </DeleteDialog>
    );
  }
  return (
    <Dialog
      width={uses.data && 'medium'}
      open
      onClose={onClose}
      title={uses.data ? text.cannotDelete(name) : own.deleteQuestion(name)}
      intro={uses.data && text.inVersions}
    >
      <Content {...uses} kind="text">
        {({ versions }) => (
          <ul className="flex list-disc flex-col gap-1 ps-5">
            {versions.map(({ id, name, numbers, inBin }) => (
              <li key={id}>
                <bdi>{name}</bdi>,{' '}
                {text.versions(list(numbers.map((one) => number(one))), numbers.length)}
                {inBin && `, ${text.inBin}`}
              </li>
            ))}
            {live.patterns.map(({ id, name }) => (
              <li key={id}>{text.syncedPattern(isolate(name))}</li>
            ))}
            {live.forms.map(({ id, name, inBin }) => (
              <li key={id}>
                {text.form(isolate(name))}
                {inBin && `, ${text.inBin}`}
              </li>
            ))}
            {live.pages.map(({ id, name, inBin }) => (
              <li key={id}>
                {text.page(isolate(name))}
                {inBin && `, ${text.inBin}`}
              </li>
            ))}
          </ul>
        )}
      </Content>
    </Dialog>
  );
}
