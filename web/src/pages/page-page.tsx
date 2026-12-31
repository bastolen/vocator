import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';

import { api, MergeFieldsContext, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  Dialog,
  FormErrors,
  goTo,
  Page,
  Stack,
  Tabs,
  toast,
  useWords,
} from '@vocator/ui-kit';

import { hasOtherFields, leavesOf } from '../../../server/src/email-content.ts';
import { directionOf, type PageContent } from '../../../server/src/page-content.ts';
import { OwnCategories } from '../categories/own-categories.tsx';
import { Discard, type Version } from '../editor/versions.tsx';
import {
  useDraft,
  type Content as EmailContent,
  type Home,
  type Problem,
} from '../emails/draft.ts';
import { Editor } from '../emails/editor.tsx';
import { InPageContext } from '../emails/in-page.ts';
import { useMergeSources } from '../emails/merge-fields.ts';
import { NotSaved, useLeave, useSay } from '../emails/not-saved.tsx';
import { lastAddress } from '../list-address.ts';
import { sure } from '../sure.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { PageLink } from './address.tsx';
import { PageMenu } from './page-menu.tsx';
import { PagePreview } from './page-preview.tsx';
import { PageSettings } from './page-settings.tsx';
import { PageViews } from './page-views.tsx';
import { PageStatus } from './pages-page.tsx';
import { pageWords, type PageWords } from './words.ts';

interface LandingPage {
  id: string;
  name: string;
  address: string;
  isHome: boolean;
  publicUrl: string;
  /** Whether landing pages load a tag manager. */
  hasTagCode: boolean;
  draft: PageContent;
  revision: string;
  published: PageContent | null;
  publishedRevision: string | null;
  problems: Problem[];
}

const home: Home<PageContent> = {
  path: '/pages',
  load: (id) => api<LandingPage>(`/pages/${id}`),
  toSave: (_name, content) => ({ content }),
};

export function PagePage() {
  const own = useWords(words);
  const { may } = useUser();
  const { id } = useParams();
  const page = useApi<LandingPage>(`/pages/${id}`);
  const { isLoading, fields } = useMergeSources({ inPage: true });
  if (!page.data || isLoading) {
    return (
      <Page title={own.pages} back={lastAddress('/pages')}>
        <Content {...page} {...(page.data && { state: 'loading' })} kind="form">
          {() => null}
        </Content>
      </Page>
    );
  }
  const Shown = may('pages.edit') ? EditPage : ReadPage;
  return (
    <InPageContext value>
      <MergeFieldsContext value={fields}>
        <Shown key={id} page={page.data} reload={page.reload} />
      </MergeFieldsContext>
    </InPageContext>
  );
}

interface Props {
  page: LandingPage;
  reload: () => void;
}

/** Says what this version means for visitors. */
const explain = (text: PageWords, is: { published: boolean; changed: boolean; live: boolean }) =>
  !is.published
    ? text.draftText
    : is.live
      ? text.liveOnly
      : is.changed
        ? text.newerText
        : text.liveText;

/** What someone has to know about the merge tags and the forms on the page. */
function useExplained() {
  const { personalText, tryForm } = useWords(pageWords);
  return (text: string, blocks: PageContent['blocks']) =>
    [
      text,
      ...(hasOtherFields(blocks, { ids: new Set(), complete: true }) ? [personalText] : []),
      ...(leavesOf(blocks).some(({ type }) => type === 'form') ? [tryForm] : []),
    ].join(' ');
}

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
      setSearch({ tab, ...(version && { version }) }, { replace: true }),
  };
}

/** For someone who may only look. */
function ReadPage({ page, reload }: Props) {
  const text = useWords(pageWords);
  const navigate = useNavigate();
  const explained = useExplained();
  const { id, name, address, isHome, publicUrl, revision, publishedRevision } = page;
  const published = page.published !== null;
  const { tab, which, go } = useView(published ? 'live' : 'draft');
  const changed = revision !== publishedRevision;
  const isLive = which === 'live' && published;
  return (
    <Page
      title={name}
      back={lastAddress('/pages')}
      intro={
        <span className="flex flex-wrap items-center gap-x-4">
          <PageStatus {...{ published, changed, isHome }} />
          <PageLink url={published && `${publicUrl}/${address}`} address={address} />
        </span>
      }
      actions={
        <PageMenu
          page={{ id, name, address, isHome, published }}
          onChanged={reload}
          onDeleted={() => navigate(lastAddress('/pages'))}
        />
      }
    >
      <Tabs
        label={text.parts}
        value={tab === 'preview' ? 'preview' : 'details'}
        onChange={(tab) => go(tab)}
        tabs={(['details', 'preview'] as const).map((id) => ({ id, title: text[id] }))}
      >
        {tab !== 'preview' ? (
          <Stack gap="large">
            <PageViews {...{ id, published }} />
            <OwnCategories kind="pages" id={id} />
          </Stack>
        ) : (
          <PagePreview
            {...{ id, name }}
            revision={isLive ? sure(publishedRevision) : revision}
            published={published && changed}
            which={isLive ? 'live' : 'draft'}
            onWhich={(version) => go('preview', version)}
          >
            {explained(
              explain(text, { published, changed, live: isLive }),
              (isLive ? sure(page.published) : page.draft).blocks,
            )}
          </PagePreview>
        )}
      </Tabs>
    </Page>
  );
}

/**
 * The page of one landing page: the editor, the settings, the views, the preview and publishing.
 */
function EditPage({ page, reload }: Props) {
  const text = useWords(pageWords);
  const navigate = useNavigate();
  const explained = useExplained();
  const { draft, state } = useDraft(page, home);
  const { id, name, address, isHome, publicUrl, publishedRevision } = page;
  const { content, problems, status } = state;
  const [asking, setAsking] = useState<'publish' | 'discard'>();
  const { tab, which, go: show } = useView('draft');
  /** What was still missing when someone wanted to publish. `round` makes the list come back. */
  const [wanted, setWanted] = useState<{ problems: Problem[]; round: number }>();
  const sayBlock = useSay(content.blocks);
  useLeave(draft);

  // The preview shows what the server has.
  useEffect(() => {
    if (tab === 'preview') {
      void draft.flush();
    }
  }, [tab, draft]);

  const published = page.published !== null;
  // While something is not saved, the revision is still the one before it.
  const changed = state.revision !== publishedRevision || !draft.isSaved();
  const isLive = which === 'live' && published;

  const say = (problem: Problem) =>
    problem.at === 'title'
      ? text.titleEmpty
      : problem.at === 'picture'
        ? text.pictureGone
        : sayBlock(problem);
  // Nobody expects that something was deleted, so that is there right away.
  const shown = problems.filter(
    ({ at, problem }) =>
      ['gone', 'file-gone'].includes(problem) || wanted?.problems.some((other) => other.at === at),
  );
  const errorOf = (at: string) => shown.filter((problem) => problem.at === at).map(say)[0];

  /** The field to go to. It can be on another tab, which has to be there first. */
  const [aim, setAim] = useState<string>();
  useEffect(() => {
    if (aim && goTo(aim)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- The field is only there after the draw before this.
      setAim(undefined);
    }
  }, [aim, tab]);

  const change = (change: Partial<PageContent>) =>
    draft.change({ content: { ...draft.get().content, ...change } });

  // The editor is the one for emails, which have a few more parts.
  const { theme, style, blocks } = content;
  const asEmail = useMemo(
    (): EmailContent => ({ format: 3, subject: [], preview: [], theme, style, blocks }),
    [theme, style, blocks],
  );

  async function publish() {
    if (!(await draft.flush())) {
      return;
    }
    const { problems, revision } = draft.get();
    if (problems.length) {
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
      back={lastAddress('/pages')}
      intro={
        <span className="flex flex-wrap items-center gap-x-4 text-small">
          <PageStatus {...{ published, changed, isHome }} />
          <PageLink url={published && `${publicUrl}/${address}`} address={address} />
          {status === 'saved' && (changed ? text.draftSaved : text.saved)}
          {status === 'saving' && text.saving}
        </span>
      }
      actions={
        <>
          <PageMenu
            page={{ id, name, address, isHome, published }}
            beforeCopy={() => draft.flush()}
            onChanged={reload}
            onDeleted={() => {
              draft.forget();
              void navigate(lastAddress('/pages'));
            }}
          />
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
          errors={wanted.problems.map((problem) => ({
            field: problem.at.replace(/-link$/, ''),
            text: say(problem),
          }))}
          onGo={(field) => {
            show(['title', 'picture'].includes(field) ? 'details' : 'editor');
            setAim(field);
          }}
        />
      )}
      <Tabs
        label={text.parts}
        value={tab}
        onChange={(tab) => show(tab)}
        tabs={tabs.map((id) => ({ id, title: text[id] }))}
      >
        {tab === 'details' && (
          <Stack gap="large">
            <PageViews {...{ id, published }} />
            <hr className="border-line" />
            <PageSettings
              {...{ page, published, content, errorOf }}
              onChange={change}
              onMoved={reload}
            />
          </Stack>
        )}
        {tab === 'editor' && (
          <Editor
            content={asEmail}
            onChange={({ blocks, style, theme }) =>
              change({ blocks, style: style as PageContent['style'], theme })
            }
            problems={shown}
            say={say}
            direction={directionOf(content.language)}
          />
        )}
        {tab === 'preview' && (
          <PagePreview
            {...{ id, name, published }}
            revision={isLive ? sure(publishedRevision) : state.revision}
            which={isLive ? 'live' : 'draft'}
            onWhich={(version) => show('preview', version)}
          >
            {explained(
              explain(text, { published, changed, live: isLive }),
              (isLive ? sure(page.published) : content).blocks,
            )}
          </PagePreview>
        )}
      </Tabs>
      {asking === 'discard' && (
        <Discard text={text} draft={draft} onClose={() => setAsking(undefined)} onDone={done} />
      )}
      {asking === 'publish' && (
        <Publish
          page={page}
          revision={state.revision}
          onClose={() => setAsking(undefined)}
          onDone={done}
        />
      )}
    </Page>
  );
}

function Publish({
  page: { id, name, address, publicUrl, published },
  revision,
  onClose,
  onDone,
}: {
  page: LandingPage;
  revision: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const text = useWords(pageWords);
  const own = useWords(words);
  const { busy, run, problem } = useTask();
  const publish = () =>
    run(async () => {
      await api(`/pages/${id}/publish`, { json: { revision } });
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
      {!published && (
        <>
          <p>{text.publishFirst}</p>
          <p className="wrap-anywhere">
            <bdi dir="ltr">{`${publicUrl}/${address}`}</bdi>
          </p>
        </>
      )}
      {problem && <p className="text-danger">{problem}</p>}
    </Dialog>
  );
}
