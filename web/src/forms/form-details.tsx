import { PencilSimpleIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Bars,
  Button,
  Content,
  Dialog,
  IconButton,
  Section,
  Segmented,
  Stack,
  TextArea,
  TextLink,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { mostActions, type FormAction } from '../../../server/src/form-content.ts';
import type { FormResultDays } from '../../../server/src/form-counts.ts';
import type { FormUse } from '../../../server/src/page-forms.ts';
import { OwnCategories } from '../categories/own-categories.tsx';
import { FormPoints } from '../scores/form-points.tsx';
import { sure } from '../sure.ts';
import { useWide } from '../use-phone.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { actionWords } from './action-words.ts';
import { FormActions, ReadActions } from './form-actions.tsx';
import { formWords } from './words.ts';

interface Props {
  form: { id: string; description: string };
  published: boolean;
  reload: () => void;
  /** Those of the draft for who may change them, and otherwise those that run now. */
  actions?: FormAction[];
  /** Whether the actions are other ones than those that run now. */
  notLive?: boolean;
  errorOf?: (at: string) => string | undefined;
  /** Gets the newest actions, because Undo can come after another change. */
  onActions?: (change: (actions: FormAction[]) => FormAction[]) => void;
}

/** What a form is for, how it does, what happens after sending, and where it is. */
export function FormDetails({ form, published, reload, ...actions }: Props) {
  // Under each other, what it is for comes first.
  const wide = useWide();
  const about = <Description form={form} reload={reload} />;
  return (
    <div className="grid items-start gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,400px)]">
      {!wide && about}
      <Results id={form.id} published={published} />
      <Stack gap="large">
        {wide && about}
        <OwnCategories kind="forms" id={form.id} />
        <Actions {...actions} />
        <FormPoints actions={actions.actions} />
        <Uses id={form.id} />
      </Stack>
    </div>
  );
}

/** They are in the draft, so the editor and this page show the same. */
function Actions({
  actions = [],
  notLive,
  errorOf = () => undefined,
  onActions,
}: Pick<Props, 'actions' | 'notLive' | 'errorOf' | 'onActions'>) {
  const text = useWords(actionWords);
  function change(next: FormAction[]) {
    const at = actions.findIndex(({ id }) => !next.some((other) => other.id === id));
    const removed = actions[at];
    sure(onActions)(() => next);
    if (!removed) {
      return;
    }
    const undone = toast({
      title: text.removed,
      action: {
        label: text.undo,
        onClick: () => {
          undone.close();
          sure(onActions)((now) =>
            now.length < mostActions && !now.some(({ id }) => id === removed.id)
              ? now.toSpliced(at, 0, removed)
              : now,
          );
        },
      },
    });
  }
  return (
    <Section title={text.title}>
      {onActions ? (
        <FormActions
          actions={actions}
          errorOf={(id) => errorOf(`action-${id}`)}
          onChange={change}
        />
      ) : (
        <ReadActions actions={actions} />
      )}
      {notLive && <p className="text-small text-text-muted">{text.notLive}</p>}
    </Section>
  );
}

function Description({ form: { id, description }, reload }: Pick<Props, 'form' | 'reload'>) {
  const text = useWords(formWords);
  const mayEdit = useUser().may('forms.edit');
  const [open, setOpen] = useState(false);
  return (
    <Section
      title={text.description}
      actions={
        mayEdit &&
        description && (
          // The title stays level with the one next to it.
          <span className="-my-2">
            <IconButton
              icon={PencilSimpleIcon}
              label={text.editDescription}
              onClick={() => setOpen(true)}
            />
          </span>
        )
      }
    >
      {description ? (
        <p dir="auto" className="wrap-anywhere whitespace-pre-line">
          {description}
        </p>
      ) : (
        <p className="text-text-muted">{text.noDescription}</p>
      )}
      {mayEdit && !description && (
        <Button kind="second" className="self-start" onClick={() => setOpen(true)}>
          {text.addDescription}
        </Button>
      )}
      {open && (
        <EditDescription
          {...{ id, description }}
          onClose={() => setOpen(false)}
          onDone={() => {
            setOpen(false);
            reload();
          }}
        />
      )}
    </Section>
  );
}

function EditDescription({
  id,
  description,
  onClose,
  onDone,
}: {
  id: string;
  description: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const text = useWords(formWords);
  const own = useWords(words);
  const { busy, run, problem } = useTask();
  const [value, setValue] = useState(description);
  const save = () =>
    run(async () => {
      const json = { description: value };
      await api(`/forms/${id}/description`, { method: 'PUT', json });
      toast({ title: text.described });
      onDone();
    });
  return (
    <Dialog
      large
      open
      onClose={onClose}
      onSubmit={save}
      title={description ? text.editDescription : text.addDescription}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{own.save}</Button>
        </>
      }
    >
      <TextArea
        autoFocus
        label={text.description}
        hint={text.descriptionHint}
        error={problem}
        rows={4}
        maxLength={500}
        value={value}
        onChange={({ target }) => setValue(target.value)}
      />
    </Dialog>
  );
}

const periods = ['7', '30', '90'] as const;

function Results({ id, published }: { id: string; published: boolean }) {
  const text = useWords(actionWords);
  const { may } = useUser();
  const { number, date, locale } = useLanguage();
  const [period, setPeriod] = useState<(typeof periods)[number]>('30');
  const results = useApi<FormResultDays>(`/forms/${id}/results?days=${period}`);
  // At noon, so no time zone makes it the day before.
  const dayOf = (day: string) =>
    date(new Date(`${day}T12:00:00`), { day: 'numeric', month: 'long' });
  if (!published) {
    return (
      <Section title={text.resultsTitle}>
        <p className="text-text-muted">{text.noResults}</p>
      </Section>
    );
  }
  return (
    <Section title={text.resultsTitle}>
      <Stack>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-prose text-text-muted">{text.resultsText}</p>
          <Segmented
            label={text.period}
            value={period}
            onChange={setPeriod}
            options={periods.map((days) => ({ value: days, label: text.lastDays(number(+days)) }))}
          />
        </div>
        <Content {...results}>
          {({ days, seen, started, sent, spam }) => {
            const part = (count: number) =>
              seen
                ? text.ofSeen((count / seen).toLocaleString(locale, { style: 'percent' }))
                : undefined;
            const numbers: [string, number, string?][] = [
              [text.seen, seen],
              [text.started, started, part(started)],
              [text.sent, sent, part(sent)],
            ];
            return (
              <Stack>
                <dl className="flex flex-wrap gap-x-12 gap-y-4">
                  {numbers.map(([title, count, detail]) => (
                    <div key={title} className="flex flex-col">
                      <dt className="order-2 text-small text-text-muted">{title}</dt>
                      <dd className="m-0 font-display text-[32px] leading-tight">
                        {number(count)}
                      </dd>
                      {detail && (
                        <dd className="order-3 m-0 text-small text-text-muted">{detail}</dd>
                      )}
                    </div>
                  ))}
                </dl>
                <div className="flex flex-col gap-2">
                  <h3 className="font-semibold">{text.perDay}</h3>
                  <Bars
                    label={text.chart(number(sent), number(days.length))}
                    bars={days.map(({ day, sent }) => ({ label: dayOf(day), value: sent }))}
                  />
                </div>
                {spam > 0 && (
                  <p className="text-small text-text-muted">
                    {text.spam(spam, number(spam))}{' '}
                    {may('entries.view') && (
                      <TextLink to={`/forms/${id}/entries?tab=spam`}>{text.look}</TextLink>
                    )}
                  </p>
                )}
              </Stack>
            );
          }}
        </Content>
      </Stack>
    </Section>
  );
}

/** Where people see it, as far as Vocator knows. */
function Uses({ id }: { id: string }) {
  const text = useWords(formWords);
  const uses = useApi<{ uses: FormUse[]; hidden: number }>(`/forms/${id}/uses`);
  return (
    <Section title={text.where}>
      <Content {...uses} kind="text">
        {({ uses, hidden }) => (
          <>
            {uses.length > 0 && (
              <ul className="flex flex-col gap-2">
                {uses.map(({ kind, id, name }) => (
                  <li key={id}>
                    {kind === 'page' ? (
                      <TextLink to={`/pages/${id}`}>
                        <bdi>{name}</bdi>
                      </TextLink>
                    ) : (
                      <>
                        {text.pattern}: <bdi>{name}</bdi>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {hidden > 0 && <p className="text-text-muted">{text.hiddenUses}</p>}
            {!uses.length && !hidden && <p className="text-text-muted">{text.nowhere}</p>}
          </>
        )}
      </Content>
    </Section>
  );
}
