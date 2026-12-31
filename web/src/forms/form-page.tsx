import { useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useNavigate, useParams, useSearchParams } from 'react-router';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import { Button, Content, Dialog, FormErrors, Page, Tabs, toast, useWords } from '@vocator/ui-kit';

import {
  questionsIn,
  type FormAction,
  type FormContent,
} from '../../../server/src/form-content.ts';
import type { FormProblem } from '../../../server/src/form-problems.ts';
import { Discard, type Version } from '../editor/versions.tsx';
import { useDraft, type Home } from '../emails/draft.ts';
import { NotSaved, useLeave } from '../emails/not-saved.tsx';
import { lastAddress } from '../list-address.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { keepNames } from './blocks.ts';
import { FormDetails } from './form-details.tsx';
import { FormEditor } from './form-editor.tsx';
import { FormMenu } from './form-menu.tsx';
import { FormPreview } from './form-preview.tsx';
import { FormStatus } from './forms-page.tsx';
import { EntriesLink, PlaceButton } from './place-dialog.tsx';
import { FormFieldsContext, useLoadFields } from './use-form-fields.ts';
import { useSayForm } from './use-say-form.ts';
import { formWords, type FormWords } from './words.ts';

interface Form {
  id: string;
  name: string;
  /** What it is for. Only colleagues see it. */
  description: string;
  draft: FormContent;
  revision: string;
  published: FormContent | null;
  publishedRevision: string | null;
  problems: FormProblem[];
  /** Where visitors get it. */
  address: string;
  /** What a website loads to show it. */
  script: string;
  websites: string[];
  ownHtml: boolean;
}

const home: Home<FormContent, FormProblem> = {
  path: '/forms',
  load: (id) => api<Form>(`/forms/${id}`),
  toSave: (_name, content) => ({ content }),
};

export function FormPage() {
  const own = useWords(words);
  const { may } = useUser();
  const { id } = useParams();
  const form = useApi<Form>(`/forms/${id}`);
  const fields = useLoadFields();
  const missing = form.data ? fields : form;
  if (!form.data || !fields.data) {
    return (
      <Page title={own.forms} back={lastAddress('/forms')}>
        <Content {...(missing as typeof form)} kind="form">
          {() => null}
        </Content>
      </Page>
    );
  }
  const Form = may('forms.edit') ? EditForm : ReadForm;
  return (
    <FormFieldsContext value={fields.data}>
      <Form key={id} form={form.data} reload={form.reload} />
    </FormFieldsContext>
  );
}

interface Props {
  form: Form;
  reload: () => void;
}

/** Says what this version means for visitors. */
const explain = (text: FormWords, is: { published: boolean; changed: boolean; live: boolean }) =>
  !is.published
    ? text.draftText
    : is.live
      ? text.liveOnly
      : is.changed
        ? text.newerText
        : text.liveText;

const tabs = ['details', 'editor', 'preview'] as const;
type Tab = (typeof tabs)[number];

/** The tab and the version are in the address, so Back and a reload keep them. */
function useView(first: Version) {
  const [search, setSearch] = useSearchParams();
  const version = search.get('version');
  return {
    tab: tabs.find((tab) => tab === search.get('tab')) ?? 'details',
    which: version === 'live' || version === 'draft' ? version : first,
    go: (tab: Tab, version?: Version) =>
      setSearch({ tab, ...(version && { version }) }, { replace: true, flushSync: true }),
  };
}

const isSame = (some: FormAction[] = [], others: FormAction[] = []) =>
  JSON.stringify(some) === JSON.stringify(others);

/** For someone who may only look. */
function ReadForm({ form, reload }: Props) {
  const text = useWords(formWords);
  const navigate = useNavigate();
  const { name, revision, published: live, publishedRevision } = form;
  const { tab, which, go } = useView(live ? 'live' : 'draft');
  const published = live !== null;
  const changed = revision !== publishedRevision;
  return (
    <Page
      title={name}
      back={lastAddress('/forms')}
      intro={<FormStatus published={published} changed={changed} />}
      actions={
        <>
          <FormMenu
            form={form}
            onRenamed={reload}
            onDeleted={() => navigate(lastAddress('/forms'))}
          />
          <EntriesLink id={form.id} />
          <PlaceButton form={form} reload={reload} />
        </>
      }
    >
      <Tabs
        label={text.parts}
        value={tab === 'preview' ? 'preview' : 'details'}
        onChange={(tab) => go(tab)}
        tabs={(['details', 'preview'] as const).map((id) => ({ id, title: text[id] }))}
      >
        {tab !== 'preview' ? (
          <FormDetails {...{ form, published, reload }} actions={(live ?? form.draft).actions} />
        ) : (
          <FormPreview
            id={form.id}
            revision={revision}
            content={which === 'live' && live ? live : form.draft}
            published={published && changed}
            which={which}
            onWhich={(version) => go('preview', version)}
          >
            {explain(text, { published, changed, live: which === 'live' && published })}
          </FormPreview>
        )}
      </Tabs>
    </Page>
  );
}

/**
 * The page of one form: the editor, the details, the preview, and the dialogs to publish or
 * discard.
 */
function EditForm({ form, reload }: Props) {
  const text = useWords(formWords);
  const navigate = useNavigate();
  const { draft, state } = useDraft(form, home);
  const { name, published: live, publishedRevision } = form;
  const { content, problems, status } = state;
  const [asking, setAsking] = useState<'publish' | 'discard'>();
  const { tab, which, go: show } = useView('draft');
  /** What was still missing when someone wanted to publish. `round` makes the list come back. */
  const [wanted, setWanted] = useState<{ problems: FormProblem[]; round: number }>();
  const say = useSayForm(content.blocks);
  const go = useRef<(at: string) => void>(null);
  const known = useMemo(
    () => new Map(questionsIn(live?.blocks ?? []).map((question) => [question.id, question])),
    [live],
  );
  useLeave(draft);

  const published = live !== null;
  // While something is not saved, the revision is still the one before it.
  const changed = state.revision !== publishedRevision || !draft.isSaved();

  // Nobody expects that something was deleted, so that is there right away.
  const shown = problems.filter(
    ({ at, problem }) =>
      ['gone', 'file-gone', 'field-gone', 'plugin'].includes(problem) ||
      wanted?.problems.some((other) => other.at === at),
  );

  async function publish() {
    if (!(await draft.flush())) {
      return;
    }
    const { problems, revision } = draft.get();
    if (problems.length) {
      show('editor');
      return setWanted((before) => ({ problems, round: (before?.round ?? 0) + 1 }));
    }
    if (revision === publishedRevision) {
      return void toast({ kind: 'info', title: text.nothingNew });
    }
    setAsking('publish');
  }

  const done = () => {
    setAsking(undefined);
    setWanted(undefined);
    reload();
  };

  return (
    <Page
      compact
      title={name}
      back={lastAddress('/forms')}
      intro={
        <span className="flex flex-wrap items-center gap-x-4 text-small">
          <FormStatus published={published} changed={changed} />
          {status === 'saved' && (changed ? text.draftSaved : text.saved)}
          {status === 'saving' && text.saving}
        </span>
      }
      actions={
        <>
          <FormMenu
            form={form}
            beforeCopy={() => draft.flush()}
            onRenamed={reload}
            onDeleted={() => {
              draft.forget();
              void navigate(lastAddress('/forms'));
            }}
          />
          <EntriesLink id={form.id} />
          <PlaceButton form={form} reload={reload} />
          {published && changed && (
            <Button kind="second" onClick={() => setAsking('discard')}>
              {text.discard}
            </Button>
          )}
          <Button onClick={publish}>{text.publish}</Button>
        </>
      }
    >
      <NotSaved draft={draft} reload={reload} own={text} />
      {wanted && problems.length > 0 && (
        <FormErrors
          compact
          key={wanted.round}
          errors={wanted.problems.map((problem) => ({ field: problem.at, text: say(problem) }))}
          onGo={(at) => {
            flushSync(() => show('editor'));
            go.current?.(at);
          }}
        />
      )}
      <Tabs
        label={text.parts}
        value={tab}
        onChange={(tab) => show(tab)}
        tabs={tabs.map((id) => ({ id, title: text[id] }))}
      >
        {tab === 'details' ? (
          <FormDetails
            {...{ form, published, reload }}
            actions={content.actions}
            notLive={published && !isSame(content.actions, live.actions)}
            errorOf={(at) => shown.filter((problem) => problem.at === at).map(say)[0]}
            onActions={(change) => {
              const { content } = draft.get();
              draft.change({ content: { ...content, actions: change(content.actions ?? []) } });
            }}
          />
        ) : tab === 'editor' ? (
          <FormEditor
            content={content}
            published={known}
            // An Undo can go back to before it was published, when a name could still change.
            onChange={({ blocks, ...more }) =>
              draft.change({
                content: { ...draft.get().content, ...more, blocks: keepNames(blocks, known) },
              })
            }
            problems={shown}
            say={say}
            go={go}
          />
        ) : (
          <FormPreview
            id={form.id}
            revision={state.revision}
            content={which === 'live' && live ? live : content}
            published={published}
            which={which}
            onWhich={(version) => show('preview', version)}
          >
            {explain(text, { published, changed, live: which === 'live' && published })}
          </FormPreview>
        )}
      </Tabs>
      {asking === 'discard' && (
        <Discard text={text} draft={draft} onClose={() => setAsking(undefined)} onDone={done} />
      )}
      {asking === 'publish' && (
        <Publish
          form={form}
          revision={state.revision}
          onClose={() => setAsking(undefined)}
          onDone={done}
        />
      )}
    </Page>
  );
}

function Publish({
  form: { id, name, published },
  revision,
  onClose,
  onDone,
}: {
  form: Form;
  revision: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const text = useWords(formWords);
  const own = useWords(words);
  const { busy, run, problem } = useTask();
  const publish = () =>
    run(async () => {
      await api(`/forms/${id}/publish`, { json: { revision } });
      toast({ title: text.published });
      onDone();
    });
  return (
    <Dialog
      open
      onClose={onClose}
      onSubmit={publish}
      title={text.publishTitle(`\u2068${name}\u2069`)}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{text.publish}</Button>
        </>
      }
    >
      <p>{text.publishText}</p>
      {!published && <p>{text.publishNames}</p>}
      {problem && <p className="text-danger">{problem}</p>}
    </Dialog>
  );
}
