import { FileIcon, TrashIcon } from '@phosphor-icons/react';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';

import { api, useApi, useUser, type ApiError } from '@vocator/plugin-kit/screen';
import {
  Button,
  Dialog,
  Field,
  Glyph,
  IconButton,
  NoAccess,
  Notice,
  Page,
  PreviewCards,
  SelectField,
  useLanguage,
  useWords,
  type PreviewCard,
} from '@vocator/ui-kit';

import type { Theme } from '../../../server/src/email-style.ts';
import type { EmailKind } from '../../../server/src/unsubscribing.ts';
import { lastAddress } from '../list-address.ts';
import { useCloseOver } from '../over.ts';
import { useFilledIn } from '../search/filled-in.ts';
import { themeWords } from '../settings/theme-words.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { KindField } from './kind.tsx';
import { SmallPreview } from './small-preview.tsx';
import { styleWords } from './style-words.ts';
import { DeleteTemplate, savedDetail, type Saved } from './templates.tsx';
import { emailWords } from './words.ts';

interface Templates {
  themes: {
    id: string | null;
    theme: Theme;
    isDefault: boolean;
    templates: { id: string; name: string }[];
  }[];
  saved: Saved[];
}

const empty = 'empty';

/**
 * Asks for a name, the theme, and what to start with when that theme has templates. Then it opens the
 * email, or leaves that to `onMade`.
 */
export function NewEmail({
  onClose,
  onMade,
}: {
  onClose: () => void;
  onMade?: (id: string) => void;
}) {
  const text = useWords(emailWords);
  const themeText = useWords(themeWords);
  const own = useWords(words);
  const style = useWords(styleWords);
  const { language } = useLanguage();
  const navigate = useNavigate();
  const found = useApi<Templates>('/themes');
  const given = useFilledIn('/emails/new');
  const [name, setName] = useState(given);
  const [kind, setKind] = useState<EmailKind>('marketing');
  const [start, setStart] = useState(empty);
  /** Until someone chooses, it is the theme for new emails. */
  const [wanted, setWanted] = useState<string | null>();
  const [deleting, setDeleting] = useState<Saved>();
  const choices = useRef<HTMLDivElement>(null);
  const { busy, run, problem, error, clear } = useTask();
  const isGone = ['no-template', 'no-theme'].includes(error?.code ?? '');

  const themes = found.data?.themes ?? [];
  // What someone chose can be deleted in the meantime.
  const theme = themes.find(({ id }) => id === wanted) ?? themes.find(({ isDefault }) => isDefault);
  const nameOf = ({ id, theme }: (typeof themes)[number]) =>
    id ? (theme.names?.[language] ?? theme.name) : style.noTheme;

  const card = ({ id, name }: { id: string; name: string }) => ({
    ...{ value: id, title: name },
    preview: <SmallPreview name={name} src={`/auth/api/templates/${id}/preview`} />,
  });
  const options: PreviewCard<string>[] = [
    ...(theme?.templates ?? []).map((template) => ({ ...card(template), detail: text.fromTheme })),
    ...(found.data?.saved ?? [])
      // Nobody can choose a deleted theme, so its templates are with every theme.
      .filter(({ usedTheme, themeIsDeleted }) => themeIsDeleted || usedTheme === theme?.id)
      .map((template) => ({
        ...card(template),
        detail: template.themeIsDeleted
          ? savedDetail(themeText, template)
          : text.savedBy(template.maker ? `\u2068${template.maker}\u2069` : undefined),
        action: template.mayDelete && (
          <IconButton
            icon={TrashIcon}
            label={themeText.deleteThis(template.name)}
            onClick={() => setDeleting(template)}
          />
        ),
      })),
  ];
  /** With any theme, so the window stays as wide as it is. */
  const hasTemplates = Boolean(
    found.data?.saved.length || themes.some(({ templates }) => templates.length),
  );
  const chosen = options.some(({ value }) => value === start) ? start : empty;

  const make = () =>
    run(async () => {
      const json = {
        ...{ name, kind },
        ...(chosen === empty ? { theme: theme?.id } : { template: chosen }),
      };
      try {
        const { id } = await api<{ id: string }>('/emails', { json });
        if (onMade) {
          onMade(id);
        } else {
          void navigate(`/emails/${id}`, { replace: true });
        }
      } catch (error) {
        // Someone deleted it while this was open.
        if (['no-template', 'no-theme'].includes((error as ApiError).code ?? '')) {
          found.reload();
        }
        throw error;
      }
    });

  function deleted() {
    setDeleting(undefined);
    found.reload();
    // The button that had the focus goes away.
    requestAnimationFrame(() =>
      choices.current?.querySelector<HTMLElement>('input:checked')?.focus(),
    );
  }

  return (
    <>
      <Dialog
        large
        open
        width={hasTemplates ? 'wide' : 'medium'}
        onClose={onClose}
        onSubmit={make}
        title={text.newEmail}
        actions={
          <>
            <Button type="button" kind="second" onClick={onClose}>
              {own.cancel}
            </Button>
            <Button busy={busy}>{text.makeEmail}</Button>
          </>
        }
      >
        <Field
          label={text.name}
          hint={text.nameHint}
          error={isGone ? undefined : problem}
          autoComplete="off"
          height={44}
          maxLength={200}
          autoFocus
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <KindField value={kind} onChange={setKind} />
        {isGone && <Notice tone="bad">{problem}</Notice>}
        {found.state === 'failed' && (
          <Notice
            tone="wait"
            action={
              <Button type="button" kind="second" size="small" onClick={found.onRetry}>
                {text.loadAgain}
              </Button>
            }
          >
            {text.templatesFailed}
          </Notice>
        )}
        {/* Without themes of your own there is nothing to choose. */}
        {theme && themes.length > 1 && (
          <SelectField
            label={style.theme}
            hint={text.themeHint}
            height={44}
            options={themes.map((row) => ({
              value: row.id ?? '',
              label: nameOf(row),
              before: <Swatches theme={row.theme} />,
            }))}
            value={theme.id ?? ''}
            onChange={(id) => {
              setWanted(id || null);
              clear();
            }}
          />
        )}
        {options.length > 0 && (
          // The buttons stay in view with many templates. The space is for the lines around a card.
          <div
            ref={choices}
            className="-m-1.5 max-h-[max(240px,100dvh-620px)] overflow-y-auto p-1.5 max-sm:max-h-[48dvh]"
          >
            <PreviewCards
              label={text.startWith}
              value={chosen}
              onChange={(start) => {
                setStart(start);
                clear();
              }}
              groups={[
                {
                  options: [
                    {
                      value: empty,
                      title: text.emptyEmail,
                      preview: <Glyph icon={FileIcon} size={32} className="text-text-muted" />,
                    },
                    ...options,
                  ],
                },
              ]}
            />
          </div>
        )}
      </Dialog>
      {/* Not in the dialog, because that is a form already. */}
      {deleting && (
        <DeleteTemplate
          template={deleting}
          onClose={() => setDeleting(undefined)}
          onDone={deleted}
        />
      )}
    </>
  );
}

/** At `/emails/new`. */
export function NewEmailScreen() {
  const text = useWords(emailWords);
  const back = lastAddress('/emails');
  const close = useCloseOver(back);
  if (!useUser().may('emails.edit')) {
    return (
      <Page title={text.newEmail} back={back}>
        <NoAccess />
      </Page>
    );
  }
  return <NewEmail onClose={close} />;
}

/** The colors that make a theme what it is, so people know it again. */
function Swatches({ theme: { colors } }: { theme: Theme }) {
  const special = colors.filter(({ key }) => !key.startsWith('on-') && !plain.includes(key));
  const background = colors.filter(({ key }) => key === 'background');
  const values = [
    ...new Set([...special.slice(0, 2), ...background].map(({ value }) => value.toLowerCase())),
  ];
  return (
    <span className="flex gap-1">
      {values.map((value) => (
        <span
          key={value}
          className="size-3.5 rounded-tag border border-control-border forced-color-adjust-none"
          style={{ backgroundColor: value }}
        />
      ))}
    </span>
  );
}
/** Colors that every theme has, and that look much the same in most of them. */
const plain = ['text', 'muted', 'background', 'content', 'line'];
