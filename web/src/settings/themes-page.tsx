import {
  ArrowsClockwiseIcon,
  DotsThreeIcon,
  DownloadSimpleIcon,
  EnvelopeSimpleIcon,
  LayoutIcon,
  PaletteIcon,
  TrashIcon,
  UploadSimpleIcon,
} from '@phosphor-icons/react';
import { useState } from 'react';

import { api, useApi } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  DeleteDialog,
  Dialog,
  Empty,
  FileField,
  IconButton,
  IconTile,
  List,
  ListItem,
  Menu,
  Notice,
  Section,
  Status,
  toast,
  useLanguage,
  useWords,
  type MenuItem,
} from '@vocator/ui-kit';

import type { Theme } from '../../../server/src/email-style.ts';
import type { ThemeProblem } from '../../../server/src/theme-file.ts';
import { BinMenu } from '../bin/bin-menu.tsx';
import { DeleteTemplate, savedDetail, type Saved } from '../emails/templates.tsx';
import { sure } from '../sure.ts';
import { usePhone } from '../use-phone.ts';
import { useQuickTask, useTask } from '../use-task.ts';
import { useWhen } from '../when.ts';
import { words } from '../words.ts';
import { SettingsPage } from './settings-pages.tsx';
import { themeWords } from './theme-words.ts';

interface Row {
  /** Empty for the look of Vocator itself, which is always there. */
  id: string | null;
  theme: Theme;
  isDefault: boolean;
  changedAt: string | null;
  /** Empty when that person is deleted. */
  changedBy: string | null;
  /** Who brought it. Only the plugin can replace it or take it away. */
  plugin: { title: string; titles: Record<string, string> } | null;
  /** How many drafts have it. */
  emails: number;
  pages: number;
  forms: number;
  templates: { id: string; name: string }[];
}

type Task =
  | { kind: 'upload' }
  | { kind: 'replace' | 'delete'; row: Row }
  | { kind: 'delete-template'; template: Saved };

const mostBytes = 20 * 1024 * 1024;

export function ThemesPage() {
  const text = useWords(themeWords);
  const found = useApi<{ themes: Row[]; saved: Saved[] }>('/themes');
  const [task, setTask] = useState<Task>();
  const close = () => setTask(undefined);
  const done = () => {
    close();
    found.reload();
  };
  const upload = (
    <Button icon={UploadSimpleIcon} onClick={() => setTask({ kind: 'upload' })}>
      {text.upload}
    </Button>
  );
  const hasOwn = found.data?.themes.some(({ id, plugin }) => id && !plugin);
  return (
    <SettingsPage
      of="themes"
      intro={text.intro}
      actions={
        <>
          <BinMenu kind="theme" />
          {hasOwn && upload}
        </>
      }
    >
      <Content {...found}>
        {({ themes, saved }) => (
          <div className="flex flex-col gap-10">
            <ul className="grid gap-6 lg:grid-cols-2 2xl:grid-cols-3">
              {themes.map((row) => (
                <ThemeCard key={row.id} row={row} onTask={setTask} onChanged={found.reload} />
              ))}
            </ul>
            {!hasOwn && (
              <Empty icon={PaletteIcon} title={text.noOwn} action={upload}>
                {text.noOwnText}
              </Empty>
            )}
            <SavedTemplates saved={saved} onTask={setTask} />
          </div>
        )}
      </Content>
      {task?.kind === 'upload' && <FileDialog onClose={close} onDone={done} />}
      {task?.kind === 'replace' && <FileDialog row={task.row} onClose={close} onDone={done} />}
      {task?.kind === 'delete' && <DeleteTheme row={task.row} onClose={close} onDone={done} />}
      {task?.kind === 'delete-template' && (
        <DeleteTemplate template={task.template} onClose={close} onDone={done} />
      )}
    </SettingsPage>
  );
}

/** Something of a theme in the language of the person, when the designer wrote that down. */
function useNameOf() {
  const { language } = useLanguage();
  return ({ name, names }: { name: string; names?: Record<string, string> }) =>
    names?.[language] ?? name;
}

/** One theme, with a small preview, where it is used and its menu. */
function ThemeCard({
  row,
  onTask,
  onChanged,
}: {
  row: Row;
  onTask: (task: Task) => void;
  onChanged: () => void;
}) {
  const text = useWords(themeWords);
  const own = useWords(words);
  const { language, number } = useLanguage();
  const phone = usePhone();
  const when = useWhen();
  const nameOf = useNameOf();
  const quickly = useQuickTask();
  const { id, theme, isDefault, changedAt, changedBy, plugin, emails, pages, forms, templates } =
    row;
  const name = nameOf(theme);

  const choose = () =>
    quickly(async () => {
      await api('/themes/default', { method: 'PUT', json: { id } });
      onChanged();
      toast({ title: text.nowForNew(name) });
    });

  const items: MenuItem[] = [
    { label: text.download, icon: DownloadSimpleIcon, onSelect: () => download(id) },
  ];
  if (id && !plugin) {
    const replace = () => onTask({ kind: 'replace', row });
    items.unshift({ label: text.replace, icon: ArrowsClockwiseIcon, onSelect: replace });
    const remove = () => onTask({ kind: 'delete', row });
    items.push('divider', { label: own.delete, icon: TrashIcon, danger: true, onSelect: remove });
  }
  if (!isDefault) {
    items.unshift({ label: text.useForNew, icon: EnvelopeSimpleIcon, onSelect: choose });
  }

  return (
    <li className="flex min-w-0 flex-col overflow-hidden rounded-card shadow-[0_0_0_1px_var(--color-line)]">
      <Preview theme={theme} />
      <div className="flex grow flex-col gap-4 p-5 max-sm:p-4">
        <div className="flex items-start gap-3">
          <div className="min-w-0 grow">
            <h2 className="text-subheading font-semibold wrap-anywhere">
              <bdi>{name}</bdi>
            </h2>
            <p className="text-small text-text-muted">
              {plugin
                ? text.fromPlugin(isolate(plugin.titles[language] ?? plugin.title))
                : changedAt
                  ? text.changed(when.moment(changedAt, phone), isolate(changedBy ?? text.someone))
                  : text.builtIn}
            </p>
          </div>
          <Menu
            align="end"
            items={items}
            trigger={(open) => (
              <IconButton {...open} icon={DotsThreeIcon} label={own.moreFor(name)} />
            )}
          />
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {isDefault && <Status tone="good">{text.forNew}</Status>}
          <span className="text-small text-text-muted">
            {text.emails(emails, number(emails))}
            {pages > 0 && `, ${text.pages(pages, number(pages))}`}
            {forms > 0 && `, ${text.forms(forms, number(forms))}`}
          </span>
        </div>
        <Colors theme={theme} />
        <section>
          <h3 className="text-small font-semibold">{text.templates}</h3>
          {templates.length ? (
            <ul className="mt-1 list-disc ps-5">
              {templates.map((template) => (
                <li key={template.id} className="wrap-anywhere">
                  <bdi>{template.name}</bdi>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-text-muted">{text.noTemplates}</p>
          )}
        </section>
      </div>
    </li>
  );
}

/** Keeps a name in one piece in a sentence, also from right to left. */
const isolate = (name: string) => `\u2068${name}\u2069`;

function download(id: string | null) {
  const link = document.createElement('a');
  link.href = `/auth/api/themes/${id ?? 'own'}/file`;
  link.download = '';
  link.click();
}

/** A drawing of an email in the colours of the theme. The names of the colours are below it. */
function Preview({ theme: { colors, style } }: { theme: Theme }) {
  const color = (value: string | undefined, usual: string) =>
    value?.startsWith('#') ? value : colors.find(({ key }) => key === (value ?? usual))?.value;
  const text = color(style.color, 'text');
  const bar = (backgroundColor: string | undefined, width: string, height = 5) => (
    <span className="block rounded-full" style={{ backgroundColor, width, height }} />
  );
  return (
    <div
      aria-hidden
      className="border-b border-line px-10 pt-6 forced-color-adjust-none"
      style={{ backgroundColor: color(style.background, 'background') }}
    >
      <div
        className="mx-auto flex max-w-60 flex-col gap-2.5 px-6 pt-6 pb-7"
        style={{
          backgroundColor: color(style.contentBackground, 'content'),
          borderStartStartRadius: style.borderRadius,
          borderStartEndRadius: style.borderRadius,
        }}
      >
        {bar(color(style.headings?.[1]?.color ?? style.color, 'text'), '70%', 11)}
        {bar(text, '100%')}
        {bar(text, '92%')}
        {bar(color('muted', 'muted'), '48%')}
        <span
          className="mt-1.5 flex h-6 w-24 items-center justify-center rounded-sm"
          style={{ backgroundColor: color(style.buttons?.background, 'main') }}
        >
          {bar(color(style.buttons?.color, 'on-main'), '50%')}
        </span>
      </div>
    </div>
  );
}

function Colors({ theme }: { theme: Theme }) {
  const text = useWords(themeWords);
  const nameOf = useNameOf();
  return (
    <ul aria-label={text.colors} className="flex flex-wrap gap-1.5">
      {theme.colors.map((color) => (
        <li
          key={color.key}
          title={nameOf(color)}
          className="size-6 rounded-full border border-control-border forced-color-adjust-none"
          style={{ backgroundColor: color.value }}
        >
          <span className="sr-only">{nameOf(color)}</span>
        </li>
      ))}
    </ul>
  );
}

function SavedTemplates({ saved, onTask }: { saved: Saved[]; onTask: (task: Task) => void }) {
  const text = useWords(themeWords);
  return (
    <Section title={text.saved} intro={text.savedIntro} actions={<BinMenu kind="template" />}>
      {saved.length ? (
        <List>
          {saved.map((template) => (
            <ListItem
              key={template.id}
              before={<IconTile icon={LayoutIcon} />}
              title={template.name}
              detail={savedDetail(text, template)}
              after={
                template.mayDelete && (
                  <IconButton
                    icon={TrashIcon}
                    label={text.deleteThis(template.name)}
                    onClick={() => onTask({ kind: 'delete-template', template })}
                  />
                )
              }
            />
          ))}
        </List>
      ) : (
        <p className="text-text-muted">{text.noSaved}</p>
      )}
    </Section>
  );
}

/** For a new theme, and to replace one. */
function FileDialog({
  row,
  onClose,
  onDone,
}: {
  row?: Row;
  onClose: () => void;
  onDone: () => void;
}) {
  const text = useWords(themeWords);
  const own = useWords(words);
  const nameOf = useNameOf();
  const [file, setFile] = useState<File>();
  const [mistake, setMistake] = useState<string>();
  const { busy, run, problem, error, clear } = useTask();
  const isWrong = error?.code === 'theme-wrong';

  function take(file?: File) {
    setFile(file);
    setMistake(undefined);
    clear();
  }

  async function submit() {
    if (!file) {
      return setMistake(text.chooseFile);
    }
    if (file.size > mostBytes) {
      return setMistake(text.fileTooLarge);
    }
    // The browser cannot read it any more when someone saved it again after choosing it.
    const body = await file.arrayBuffer().catch(() => undefined);
    if (!body) {
      return setMistake(text.fileChanged);
    }
    const sent = await run(() =>
      api(row ? `/themes/${row.id}` : '/themes', {
        method: row ? 'PUT' : 'POST',
        body,
        headers: { 'Content-Type': 'application/zip' },
      }),
    );
    if (!sent) {
      return;
    }
    toast({ title: row ? text.replaced : text.uploaded });
    onDone();
  }

  return (
    <Dialog
      large
      open
      onClose={onClose}
      onSubmit={submit}
      title={row ? text.replaceTitle(nameOf(row.theme)) : text.upload}
      intro={row ? text.replaceIntro : text.uploadIntro}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{row ? text.replaceButton : text.upload}</Button>
        </>
      }
    >
      <FileField
        label={text.file}
        hint={text.fileHint}
        error={mistake ?? (isWrong ? undefined : problem)}
        accept=".zip"
        fileName={file?.name}
        onFile={take}
        onRemove={() => take()}
      />
      {isWrong && (
        <Notice tone="bad" stacked title={text.notRight}>
          {text.notRightText}
          <Problems problems={sure(error).issues as ThemeProblem[]} />
        </Notice>
      )}
    </Dialog>
  );
}

function Problems({ problems }: { problems: ThemeProblem[] }) {
  const text = useWords(themeWords);
  return (
    <ul className="mt-2 flex list-disc flex-col gap-1.5 ps-4">
      {problems.map(({ problem, file, at = [], value = '' }, index) => (
        // eslint-disable-next-line react/no-array-index-key -- The same one can be there twice, and it has no state.
        <li key={index} className="wrap-anywhere">
          {file && (
            <b className="block font-semibold">
              <bdi>
                {[
                  file,
                  ...at.map((key) => (typeof key === 'number' ? text.item(key + 1) : key)),
                ].join(' › ')}
              </bdi>
            </b>
          )}
          {text.problems[problem]?.(String(value)) ?? problem}
        </li>
      ))}
    </ul>
  );
}

function DeleteTheme({
  row: { id, theme, emails, pages, forms, isDefault },
  onClose,
  onDone,
}: {
  row: Row;
  onClose: () => void;
  onDone: () => void;
}) {
  const text = useWords(themeWords);
  const own = useWords(words);
  const { number } = useLanguage();
  const name = useNameOf()(theme);
  const { busy, run, problem } = useTask();
  const remove = async () => {
    if (!(await run(() => api(`/themes/${id}`, { method: 'DELETE' })))) {
      return;
    }
    toast({ title: own.deleted(name) });
    onDone();
  };
  return (
    <DeleteDialog
      open
      busy={busy}
      onClose={onClose}
      onDelete={remove}
      title={own.deleteQuestion(name)}
      deleteLabel={text.deleteTheme}
    >
      {problem ??
        [
          emails ? text.deleteUsed(emails, number(emails)) : !pages && !forms && text.deleteUnused,
          pages > 0 && text.deleteUsedPages(pages, number(pages)),
          forms > 0 && text.deleteUsedForms(forms, number(forms)),
          text.deleteText,
          isDefault && text.deleteDefault,
          text.deleteLast,
        ]
          .filter(Boolean)
          .join(' ')}
    </DeleteDialog>
  );
}
