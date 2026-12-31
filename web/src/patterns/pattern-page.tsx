import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';

import { api, MergeFieldsContext, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  Dialog,
  FormErrors,
  goTo,
  Page,
  TextLink,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import type { Content as EmailContent, PatternContent } from '../../../server/src/email-content.ts';
import { Discard, Which, type Version } from '../editor/versions.tsx';
import { useDraft, type Doc, type Home, type Problem } from '../emails/draft.ts';
import { Editor } from '../emails/editor.tsx';
import { PageBlocksContext } from '../emails/in-page.ts';
import { useMergeSources } from '../emails/merge-fields.ts';
import { NotSaved, useLeave, useSay } from '../emails/not-saved.tsx';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { Names, PatternMenu, type Uses } from './pattern-menu.tsx';
import { Kind } from './patterns-page.tsx';
import { patternWords, type PatternWords } from './words.ts';

interface Pattern {
  id: string;
  name: string;
  category: string;
  synced: boolean;
  draft: PatternContent;
  /** That of a new email, to show the pattern in. */
  look: Pick<EmailContent, 'theme' | 'style'>;
  revision: string;
  publishedRevision: string | null;
  problems: Problem[];
}

/** As a part of an email, so it has the same editor. */
const toDoc = ({ draft, look, ...pattern }: Pattern): Doc => ({
  ...pattern,
  draft: { ...look, ...draft, subject: [], preview: [] },
});

const home: Home = {
  path: '/patterns',
  load: async (id) => toDoc(await api<Pattern>(`/patterns/${id}`)),
  toSave: (_name, { format, blocks }) => ({ content: { format, blocks } }),
};

export function PatternPage() {
  const own = useWords(words);
  const { may } = useUser();
  const { id } = useParams();
  const { data, ...answer } = useApi<Pattern>(`/patterns/${id}`);
  const { isLoading, fields } = useMergeSources();
  if (!data || isLoading) {
    return (
      <Page title={own.patterns} back="/patterns">
        <Content {...answer} data={data} {...(data && { state: 'loading' })} kind="form">
          {() => null}
        </Content>
      </Page>
    );
  }
  const Pattern = may('patterns.edit') ? EditPattern : ReadPattern;
  return (
    <MergeFieldsContext value={fields}>
      <Pattern key={id} pattern={data} reload={answer.reload} />
    </MergeFieldsContext>
  );
}

interface Props {
  pattern: Pattern;
  reload: () => void;
}

/** For someone who may only look. */
function ReadPattern({ pattern, reload }: Props) {
  const text = useWords(patternWords);
  const navigate = useNavigate();
  const { id, name, synced, revision, publishedRevision } = pattern;
  const [which, setWhich] = useState<Version>(publishedRevision ? 'live' : 'draft');
  const published = publishedRevision !== null;
  const changed = revision !== publishedRevision;
  return (
    <Page
      title={name}
      back="/patterns"
      intro={<Kind {...{ synced, published, changed }} />}
      actions={
        <PatternMenu pattern={pattern} onRenamed={reload} onDeleted={() => navigate('/patterns')} />
      }
    >
      <Which text={text} published={published && changed} which={which} onWhich={setWhich}>
        {explain(text, { synced, published, changed, live: which === 'live' })}
      </Which>
      <Shown id={id} name={name} which={which} />
      <UsedIn pattern={pattern} />
    </Page>
  );
}

/** The page of one pattern: the editor, where it is used, and the dialogs to publish or discard. */
function EditPattern({ pattern, reload }: Props) {
  const text = useWords(patternWords);
  const own = useWords(words);
  const { may } = useUser();
  const navigate = useNavigate();
  const { draft, state } = useDraft(toDoc(pattern), home);
  const { id, name, synced, publishedRevision } = pattern;
  const { content, problems, status } = state;
  const [asking, setAsking] = useState<'publish' | 'discard' | 'uses'>();
  const [which, setWhich] = useState<Version>('draft');
  /** What was still missing when someone wanted to publish. `round` makes the list come back. */
  const [wanted, setWanted] = useState<{ problems: Problem[]; round: number }>();
  const say = useSay(content.blocks);
  useLeave(draft);

  const published = publishedRevision !== null;
  // While something is not saved, the revision is still the one before it.
  const changed = state.revision !== publishedRevision || !draft.isSaved();

  // Nobody expects that something was deleted, so that is there right away.
  const shown = problems.filter(
    ({ at, problem }) =>
      ['gone', 'file-gone', 'pattern'].includes(problem) ||
      wanted?.problems.some((other) => other.at === at),
  );

  async function publish() {
    if (!(await draft.flush())) {
      return;
    }
    const { problems, revision } = draft.get();
    // Someone can fill in the rest of a normal one in each email.
    const missing = problems.filter(
      ({ at, problem }) =>
        synced || at === 'blocks' || ['gone', 'file-gone', 'pattern'].includes(problem),
    );
    if (missing.length) {
      setWhich('draft');
      return setWanted((before) => ({ problems: missing, round: (before?.round ?? 0) + 1 }));
    }
    if (revision === publishedRevision) {
      return void toast({ kind: 'info', title: text.nothingNew });
    }
    setAsking('publish');
  }

  return (
    <Page
      compact
      title={name}
      back="/patterns"
      intro={
        <span className="flex flex-wrap items-center gap-x-4 text-small">
          <Kind {...{ synced, published, changed }} />
          {status === 'saved' && (changed ? text.draftSaved : text.saved)}
          {status === 'saving' && text.saving}
        </span>
      }
      actions={
        <>
          <PatternMenu
            pattern={pattern}
            onRenamed={reload}
            onDeleted={() => {
              draft.forget();
              void navigate('/patterns');
            }}
          />
          {published && changed && (
            <Button kind="second" onClick={() => setAsking('discard')}>
              {text.discard}
            </Button>
          )}
          {(!synced || may('emails.edit')) && <Button onClick={publish}>{text.publish}</Button>}
        </>
      }
    >
      <NotSaved draft={draft} reload={reload} own={text} />
      <Which
        text={text}
        published={published}
        which={which}
        onWhich={setWhich}
        more={
          synced && (
            <Button kind="quiet" onClick={() => setAsking('uses')} className="ms-auto">
              {text.whereUsed}
            </Button>
          )
        }
      >
        {explain(text, { synced, published, changed, live: which === 'live' })}
      </Which>
      {synced && !may('emails.edit') && <p className="text-text-muted">{text.cannotPublish}</p>}
      {wanted && problems.length > 0 && (
        <FormErrors
          compact
          key={wanted.round}
          errors={wanted.problems.map((problem) => ({
            field: problem.at.replace(/-link$/, ''),
            text: say(problem),
          }))}
          onGo={goTo}
        />
      )}
      {which === 'live' ? (
        <Shown id={id} name={name} which="live" />
      ) : (
        <PageBlocksContext value>
          <Editor
            content={content}
            onChange={(change) => draft.change({ content: { ...draft.get().content, ...change } })}
            problems={shown}
            say={say}
            inPattern={synced ? 'synced' : 'normal'}
          />
        </PageBlocksContext>
      )}
      {/* Not below the editor, which fills the window. */}
      {asking === 'uses' && (
        <Dialog
          width="medium"
          open
          onClose={() => setAsking(undefined)}
          title={text.whereUsed}
          actions={
            <Button type="button" onClick={() => setAsking(undefined)}>
              {own.done}
            </Button>
          }
        >
          <PlacesWith pattern={pattern} />
        </Dialog>
      )}
      {asking === 'discard' && (
        <Discard
          text={text}
          draft={draft}
          onClose={() => setAsking(undefined)}
          onDone={() => {
            setAsking(undefined);
            setWanted(undefined);
            setWhich('draft');
            reload();
          }}
        />
      )}
      {asking === 'publish' && (
        <Publish
          pattern={pattern}
          revision={state.revision}
          onClose={() => setAsking(undefined)}
          onDone={() => {
            setAsking(undefined);
            setWanted(undefined);
            reload();
          }}
        />
      )}
    </Page>
  );
}

/** Says what this version means for emails. */
function explain(
  text: PatternWords,
  is: { synced: boolean; published: boolean; changed: boolean; live: boolean },
) {
  if (!is.published) {
    return text.draftText;
  }
  if (is.live) {
    return is.synced ? text.liveOnly : text.copyOnly;
  }
  if (is.changed) {
    return is.synced ? text.newerText : text.copyNewer;
  }
  return is.synced ? text.liveText : text.copyLive;
}

function Shown({ id, name, which }: { id: string; name: string; which: Version }) {
  const text = useWords(patternWords);
  return (
    <div className="overflow-x-auto rounded-card bg-surface-strong p-3">
      <iframe
        title={text.previewOf(name)}
        src={`/auth/api/patterns/${id}/preview${which === 'live' ? '?version=live' : ''}`}
        sandbox=""
        className="block h-[480px] w-full min-w-[660px] rounded-control bg-white"
      />
    </div>
  );
}

/** Every pattern says where it is, or why nobody knows that. */
function UsedIn({ pattern }: { pattern: Pattern }) {
  const text = useWords(patternWords);
  return (
    <section aria-labelledby={`${pattern.id}-uses`} className="flex flex-col gap-2">
      <h2 id={`${pattern.id}-uses`} className="text-lg font-semibold">
        {text.usedIn}
      </h2>
      {pattern.synced ? (
        <PlacesWith pattern={pattern} />
      ) : (
        <p className="text-text-muted">{text.normalText}</p>
      )}
    </section>
  );
}

function PlacesWith({ pattern }: { pattern: Pattern }) {
  const text = useWords(patternWords);
  const { data } = useApi<Uses>(`/patterns/${pattern.id}/uses`);
  if (!data) {
    return null;
  }
  const places = [
    ...data.emails.map((email) => ({ ...email, to: '/emails' })),
    ...data.pages.map((page) => ({ ...page, to: '/pages' })),
  ];
  return (
    <>
      <p className="text-text-muted">{places.length ? text.usedText : text.usedNowhere}</p>
      <ul>
        {places.map(({ id, name, to }) => (
          <li key={id} className="py-1">
            <TextLink to={`${to}/${id}`}>
              <bdi>{name}</bdi>
            </TextLink>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Says first which emails and landing pages change. */
function Publish({
  pattern: { id, name, synced },
  revision,
  onClose,
  onDone,
}: {
  pattern: Pattern;
  revision: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const text = useWords(patternWords);
  const own = useWords(words);
  const { number, locale } = useLanguage();
  const list = (places: string[]) => new Intl.ListFormat(locale).format(places);
  const uses = useApi<Uses>(`/patterns/${id}/uses`);
  const { busy, run, problem } = useTask();
  const publish = () =>
    run(async () => {
      const json = { revision };
      const changed = await api<{ emails: number; pages: number }>(`/patterns/${id}/publish`, {
        json,
      });
      const places = (['emails', 'pages'] as const).flatMap((kind) =>
        changed[kind] ? text[kind](changed[kind], number(changed[kind])) : [],
      );
      toast({ title: text.published(list(places)) });
      onDone();
    });
  const changing = uses.data?.emails.filter(({ version }) => version !== null) ?? [];
  const pages = uses.data?.pages.filter(({ published }) => published) ?? [];
  return (
    <Dialog
      open
      onClose={onClose}
      onSubmit={publish}
      title={text.publishTitle(name)}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy} disabled={!uses.data}>
            {text.publish}
          </Button>
        </>
      }
    >
      <Content {...uses} kind="form">
        {() => (
          <div>
            {(changing.length > 0 || !pages.length) && (
              <p>
                {synced
                  ? text.publishText(changing.length, number(changing.length))
                  : text.copyPublish}
              </p>
            )}
            {changing.length > 0 && <Names names={changing} />}
            {pages.length > 0 && (
              <>
                <p className={changing.length ? 'mt-4' : undefined}>
                  {text.publishPages(pages.length, number(pages.length))}
                </p>
                <Names names={pages} />
              </>
            )}
          </div>
        )}
      </Content>
      {problem && <p className="text-danger">{problem}</p>}
    </Dialog>
  );
}
