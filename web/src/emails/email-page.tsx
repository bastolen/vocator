import { PaperPlaneTiltIcon, PencilSimpleIcon } from '@phosphor-icons/react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';

import {
  api,
  ApiError,
  MergeFieldsContext,
  useApi,
  useMergeFields,
  useUser,
} from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  Dialog,
  Field,
  FormErrors,
  goTo,
  IconButton,
  Page,
  SelectField,
  Tabs,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { dataPrefix } from '../../../server/src/email-content.ts';
import { renameCampaign } from '../../../server/src/utm.ts';
import { CategoryField } from '../categories/tools.tsx';
import { EntryChoice } from '../forms/entry-choice.tsx';
import { Named } from '../forms/form-menu.tsx';
import { EmailSections } from '../plugin-parts.tsx';
import { useQuickTask, useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { Details } from './details.tsx';
import { nameOf, useDraft, type Email, type Problem, type Version } from './draft.ts';
import { EmailMenu } from './email-menu.tsx';
import { State } from './emails-page.tsx';
import { KindOf } from './kind.tsx';
import { useMergeSources } from './merge-fields.ts';
import { NotSaved, useLeave, useSay } from './not-saved.tsx';
import { isDraft, Preview, useVersions } from './preview.tsx';
import { Publish, type PublishWarning } from './publish.tsx';
import { resultWords } from './results-words.ts';
import { Results } from './results.tsx';
import { sendWords } from './send-words.ts';
import { Send } from './send.tsx';
import { Versions } from './versions.tsx';
import { emailWords } from './words.ts';
import { Write } from './write.tsx';

type Tab = 'details' | 'editor' | 'preview' | 'versions' | 'send' | 'results';

interface Props {
  email: Email;
  reload: () => void;
  canEmail: boolean;
}

export function EmailPage({ canEmail }: { canEmail: boolean }) {
  const own = useWords(words);
  const { may } = useUser();
  const { id } = useParams();
  const answer = useApi<Email>(`/emails/${id}`);
  const campaign = useCampaign();
  const back = useBack();
  const { isLoading, fields } = useMergeSources({ campaign });
  if (!answer.data || isLoading) {
    return (
      <Page title={own.emails} back={back}>
        <Content {...answer} {...(answer.data && { state: 'loading' })} kind="form">
          {() => null}
        </Content>
      </Page>
    );
  }
  const props = { email: answer.data, reload: answer.reload, canEmail };
  if (!may('emails.edit')) {
    return <ReadEmail key={id} {...props} />;
  }
  return (
    <MergeFieldsContext value={fields}>
      <EditEmail key={id} {...props} />
    </MergeFieldsContext>
  );
}

/** The campaign that someone came from. It is in the address, so a reload keeps it. */
const useCampaign = () => useSearchParams()[0].get('campaign');

/** Back to that campaign, or else to all emails. */
function useBack() {
  const campaign = useCampaign();
  return campaign ? `/campaigns/${encodeURIComponent(campaign)}` : '/emails';
}

/** The tab and the version are in the address, so Back and a reload keep them. */
function useTab(first: Tab) {
  const [search, setSearch] = useSearchParams();
  const wanted = search.get('tab') as Tab | null;
  const campaign = search.get('campaign');
  const go = (tab: Tab, version?: string) =>
    setSearch(
      { tab, ...(version && { version }), ...(campaign && { campaign }) },
      { replace: true },
    );
  return { tab: wanted ?? first, which: search.get('version') ?? 'draft', go };
}

/** The merge tags, also those of the extra data that this email says it can get. */
function useWithData({ data }: Email['draft']) {
  const text = useWords(emailWords);
  const others = useMergeFields();
  return useMemo(
    () => [
      ...others,
      ...(data ?? []).map(({ name }) => ({
        ...{ id: `${dataPrefix}${name}`, label: name, group: text.extraData },
      })),
    ],
    [others, data, text],
  );
}

/** For someone who may only look. */
function ReadEmail({ email, canEmail }: Props) {
  const text = useWords(emailWords);
  const send = useWords(sendWords);
  const results = useWords(resultWords);
  const navigate = useNavigate();
  const { tab, which, go } = useTab('preview');
  const back = useBack();
  const { id, name, kind, draft, revision, publishedRevision, versions } = email;
  return (
    <Page
      title={name}
      back={back}
      intro={
        <span className="flex flex-wrap items-center gap-x-4 text-small">
          <KindOf kind={kind} />
          <State version={versions[0]?.number ?? null} changed={revision !== publishedRevision} />
          <CategoryField kind="emails" id={id} />
        </span>
      }
      actions={<EmailMenu id={id} name={name} kind={kind} onDeleted={() => navigate(back)} />}
    >
      <Tabs
        label={text.parts}
        more
        value={['versions', 'send', 'results'].includes(tab) ? tab : 'preview'}
        onChange={(tab) => go(tab)}
        tabs={[
          { id: 'preview', title: text.preview },
          { id: 'versions', title: text.versions, count: versions.length },
          { id: 'send', title: send.send },
          ...(email.wasSent || tab === 'results'
            ? [{ id: 'results' as const, title: results.results }]
            : []),
        ]}
      >
        {tab === 'results' ? (
          <Results email={email} />
        ) : tab === 'send' ? (
          <Send email={email} canEmail={canEmail} />
        ) : tab === 'versions' ? (
          <Versions
            email={email}
            onOpen={(version) => go('preview', version)}
            onPutBack={async () => {}}
          />
        ) : (
          <Preview
            email={email}
            content={draft}
            revision={revision}
            which={which}
            onWhich={(version) => go('preview', version)}
          />
        )}
      </Tabs>
    </Page>
  );
}

/**
 * The page of one email: the editor, the preview, the versions, and the dialogs to publish and test
 * it.
 */
function EditEmail({ email, reload, canEmail }: Props) {
  const text = useWords(emailWords);
  const send = useWords(sendWords);
  const results = useWords(resultWords);
  const { number } = useLanguage();
  const navigate = useNavigate();
  const { tab, which, go } = useTab('details');
  const back = useBack();
  const { draft, state } = useDraft(email);
  const [open, setOpen] = useState<'publish' | 'test' | 'rename'>();
  /** Whether someone wants a name of only spaces. */
  const [noName, setNoName] = useState(false);
  /** What was still missing when someone wanted to publish. `round` makes the list come back. */
  const [wanted, setWanted] = useState<{ problems: Problem[]; round: number }>();
  /** What someone has to see before they publish, as of when they chose to. */
  const [warnings, setWarnings] = useState<PublishWarning[]>([]);
  const [isChecking, setIsChecking] = useState(false);
  const quickly = useQuickTask();
  const { id, versions } = email;
  const newest = versions[0]?.number ?? null;
  // While something is not saved, the revision is still the one before it.
  const changed = state.revision !== email.publishedRevision || !draft.isSaved();

  useLeave(draft);

  // The other tabs show what the server has.
  useEffect(() => {
    if (tab === 'preview' || tab === 'versions') {
      void draft.flush();
    }
  }, [tab, draft]);

  async function publish() {
    if (!(await draft.flush())) {
      return;
    }
    const { problems, revision } = draft.get();
    if (problems.length) {
      return setWanted((before) => ({ problems, round: (before?.round ?? 0) + 1 }));
    }
    if (revision === email.publishedRevision) {
      return void toast({ kind: 'info', title: text.nothingNew });
    }
    await check();
    setOpen('publish');
  }

  const check = async () => setWarnings(await api<PublishWarning[]>(`/emails/${id}/warnings`));

  const { content, problems } = state;
  const say = useSay(content.blocks);
  const fields = useWithData(content);
  // Nobody has to see what is missing before they want to publish. But a picture or a
  // pattern that someone deleted was there before, so nobody expects that.
  const shown = problems.filter(
    ({ at, problem }) =>
      ['gone', 'file-gone', 'pattern'].includes(problem) ||
      wanted?.problems.some((other) => other.at === at),
  );
  const errorOf = (at: string) => shown.filter((problem) => problem.at === at).map(say)[0];

  /** The field to go to. It can be on another tab, which has to be there first. */
  const [aim, setAim] = useState<string>();
  const goToPlace = (at: string) => {
    go(['subject', 'preview', 'replyTo'].includes(at) ? 'details' : 'editor');
    setAim(at);
  };
  useEffect(() => {
    if (aim && goTo(aim)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- The field is only there after the draw before this.
      setAim(undefined);
    }
  }, [aim, tab]);

  /** Saves by itself, like everything else in the draft. */
  function rename(typed: string) {
    const name = typed.trim();
    setNoName(!name);
    if (!name) {
      return;
    }
    const { name: old, content } = draft.get();
    if (name !== old) {
      draft.change({ name, content: renameCampaign(content, old, name) });
    }
    setOpen(undefined);
  }

  /** Shows the draft and the versions as they are now on the server. */
  async function takeOver() {
    draft.reset(await api<Email>(`/emails/${id}`));
    setWanted(undefined);
    reload();
  }

  async function putBack(version: Version) {
    if (!(await draft.flush())) {
      return;
    }
    const json = { revision: draft.get().revision, version: version.id };
    await api(`/emails/${id}/put-back`, { json });
    await takeOver();
    toast({ title: text.putBackDone(number(version.number)) });
  }

  return (
    <Page
      compact
      title={state.name.trim() || email.name}
      titleAction={
        <IconButton icon={PencilSimpleIcon} label={text.rename} onClick={() => setOpen('rename')} />
      }
      back={back}
      intro={
        <span className="flex flex-wrap items-center gap-x-4 text-small">
          <KindOf kind={email.kind} />
          <State version={newest} changed={changed} />
          {state.status === 'saved' && text.saved}
          {state.status === 'saving' && text.saving}
        </span>
      }
      actions={
        <>
          <EmailMenu
            id={id}
            name={state.name.trim() || email.name}
            kind={email.kind}
            draft={draft}
            onDeleted={() => {
              draft.forget();
              void navigate(back);
            }}
          />
          <Button kind="second" icon={PaperPlaneTiltIcon} onClick={() => setOpen('test')}>
            {text.sendTest}
          </Button>
          <Button
            busy={isChecking}
            onClick={async () => {
              setIsChecking(true);
              await quickly(publish);
              setIsChecking(false);
            }}
          >
            {text.publish}
          </Button>
        </>
      }
    >
      <NotSaved draft={draft} reload={reload} />
      {wanted && problems.length > 0 && (
        <FormErrors
          compact
          key={wanted.round}
          errors={wanted.problems.map((problem) => ({
            // The address of a button is in its settings, so this goes to the button.
            field: problem.at.replace(/-link$/, ''),
            text: say(problem),
          }))}
          onGo={goToPlace}
        />
      )}
      <Tabs
        label={text.parts}
        more
        value={tab}
        onChange={(tab) => go(tab)}
        tabs={[
          { id: 'details', title: text.details },
          { id: 'editor', title: text.editor },
          { id: 'preview', title: text.preview },
          { id: 'versions', title: text.versions, count: versions.length },
          { id: 'send', title: send.send },
          ...(email.wasSent || tab === 'results'
            ? [{ id: 'results' as const, title: results.results }]
            : []),
        ]}
      >
        {tab === 'send' && <Send email={email} canEmail={canEmail} />}
        {tab === 'results' && (
          <Results email={email} save={draft.flush} onEmailChange={() => void takeOver()} />
        )}
        <MergeFieldsContext value={fields}>
          {tab === 'details' && <Details {...{ email, draft, content, errorOf }} {...state} />}
          {tab === 'editor' && (
            <>
              <Write draft={draft} content={content} problems={problems} open={shown} say={say} />
              <EmailSections id={id} name={state.name.trim() || email.name} />
            </>
          )}
        </MergeFieldsContext>
        {tab === 'preview' && (
          <Preview
            email={email}
            content={state.content}
            revision={state.revision}
            which={which}
            onWhich={(version) => go('preview', version)}
          />
        )}
        {tab === 'versions' && (
          <Versions
            email={email}
            onOpen={(version) => go('preview', version)}
            onPutBack={putBack}
          />
        )}
      </Tabs>
      {open === 'rename' && (
        <Named
          title={text.rename}
          name={state.name}
          hint={text.nameHint}
          busy={false}
          problem={noName ? text.nameEmpty : undefined}
          onClose={() => {
            setNoName(false);
            setOpen(undefined);
          }}
          onSave={rename}
        />
      )}
      {open === 'publish' && (
        <MergeFieldsContext value={fields}>
          <Publish
            number={number((newest ?? 0) + 1)}
            warnings={warnings}
            isMarketing={email.kind === 'marketing'}
            onClose={() => setOpen(undefined)}
            onGo={(at) => {
              setOpen(undefined);
              goToPlace(at);
            }}
            onPublish={async (note) => {
              const { revision } = draft.get();
              const seen = warnings.flatMap(({ keys }) => keys);
              const json = { revision, note, seen };
              const made = await api<{ number: number }>(`/emails/${id}/publish`, { json }).catch(
                async (error) => {
                  if (error instanceof ApiError && error.code === 'new-warnings') {
                    await check();
                  }
                  throw error;
                },
              );
              setOpen(undefined);
              setWanted(undefined);
              reload();
              toast({ title: text.published(number(made.number)) });
            }}
          />
        </MergeFieldsContext>
      )}
      {open === 'test' && (
        <SendTest
          email={email}
          canEmail={canEmail}
          first={tab === 'preview' ? which : 'draft'}
          save={draft.flush}
          mayHaveAnswers={hasAnswers(state.content)}
          onClose={() => setOpen(undefined)}
          onSent={(to) => {
            setOpen(undefined);
            toast({ title: text.testSent(to) });
          }}
        />
      )}
    </Page>
  );
}

/** What is in a synced pattern is not in the email, so then it can always have answers. */
const hasAnswers = (content: Email['draft']) =>
  /entry:[a-z]|"type":"pattern"/.test(JSON.stringify(content));

function SendTest({
  email,
  canEmail,
  first,
  save,
  mayHaveAnswers,
  onClose,
  onSent,
}: {
  email: Email;
  canEmail: boolean;
  /** What to send, unless someone chooses something else. */
  first: string;
  save: () => Promise<boolean>;
  /** Whether answers of a form can be in it. */
  mayHaveAnswers: boolean;
  onClose: () => void;
  onSent: (to: string) => void;
}) {
  const text = useWords(emailWords);
  const own = useWords(words);
  const me = useUser();
  const versions = useVersions(email);
  const [which, setWhich] = useState(first);
  const [to, setTo] = useState(me.email);
  const [entry, setEntry] = useState<{ id?: string; isReady: boolean }>({ isReady: true });
  const { busy, run, problem } = useTask();
  if (!canEmail) {
    return (
      <Dialog
        open
        onClose={onClose}
        title={text.sendTest}
        intro={text.cannotTest}
        actions={<Button onClick={onClose}>{own.done}</Button>}
      />
    );
  }
  const send = async () => {
    // Without a connection, the page behind this says so.
    if (isDraft(which) && !(await save())) {
      return onClose();
    }
    const json = { to, entry: entry.id, ...(!isDraft(which) && { version: which }) };
    if (await run(() => api(`/emails/${email.id}/test`, { json }))) {
      onSent(to);
    }
  };
  const { sample } = email.people;
  return (
    <Dialog
      large
      open
      onClose={onClose}
      onSubmit={send}
      title={text.sendTest}
      intro={text.testText(nameOf(sample))}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy} disabled={!entry.isReady}>
            {text.sendIt}
          </Button>
        </>
      }
    >
      {email.versions.length > 0 && (
        <SelectField
          label={text.shown}
          options={versions}
          value={which}
          onChange={setWhich}
          height={44}
        />
      )}
      {me.may('entries.view') && me.may('forms.view') && (mayHaveAnswers || !isDraft(which)) && (
        <EntryChoice onChange={(id, isReady) => setEntry({ id, isReady })} />
      )}
      <Field
        label={text.sendTo}
        type="email"
        autoComplete="email"
        height={44}
        required
        value={to}
        error={problem}
        onChange={(event) => setTo(event.target.value)}
      />
    </Dialog>
  );
}
