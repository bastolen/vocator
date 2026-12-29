import { DotsThreeIcon, KeyIcon, TrashIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Code,
  Content,
  Details,
  IconButton,
  Menu,
  Notice,
  Page,
  SaveBar,
  Section,
  Tabs,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { useKeepTyped } from '../form-screen.tsx';
import type { Group } from '../settings/roles-page.tsx';
import { sure } from '../sure.ts';
import { useTask } from '../use-task.ts';
import { useWhen } from '../when.ts';
import { AppFields, fieldErrors, isSameDraft, misses, toDraft, toJson } from './app-form.tsx';
import { AppRequests } from './app-requests.tsx';
import { AppUsers } from './app-users.tsx';
import { Marks } from './apps-page.tsx';
import {
  useAppWords,
  useDay,
  useSummary,
  type App,
  type AppRole,
  type OAuthPlaces,
} from './apps.ts';
import { DeleteAppDialog, KeyDialog, NewKeyDialog } from './key-dialogs.tsx';
import { appWords } from './words.ts';

interface Answer {
  app: App;
  groups: Group[];
  roles: AppRole[];
  today: string;
  oauth: OAuthPlaces;
}

/** One app: what it may do, its key and what it asked for. */
export function AppPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { may } = useUser();
  const [values, setValues] = useSearchParams();
  const answer = useApi<Answer>(`/apps/${id}`);
  const [open, setOpen] = useState<'key' | 'delete'>();
  const [key, setKey] = useState<string>();
  const app = answer.data?.app;
  const text = useAppWords(app?.access ?? 'key');
  const tabs = [
    { id: 'settings', title: text.settings },
    ...(app?.access === 'user' ? [{ id: 'users', title: text.users }] : []),
    { id: 'requests', title: text.requests },
  ];
  const wanted = values.get('tab');
  const tab = tabs.some(({ id }) => id === wanted) ? sure(wanted) : 'settings';

  return (
    <Page
      title={app?.name ?? text.loading}
      back="/settings/api"
      count={app && <Marks app={app} />}
      actions={
        app && (
          <>
            {app.mayManage && app.hasSecret && (
              <Button kind="second" icon={KeyIcon} onClick={() => setOpen('key')}>
                {text.newKey}
              </Button>
            )}
            {may('apps.delete') && (
              <Menu
                align="end"
                trigger={(open) => (
                  <IconButton {...open} icon={DotsThreeIcon} label={text.moreFor(app.name)} />
                )}
                items={[
                  {
                    ...{ label: text.delete, icon: TrashIcon, danger: true },
                    onSelect: () => setOpen('delete'),
                  },
                ]}
              />
            )}
          </>
        )
      }
    >
      <Content {...answer}>
        {(data) => (
          <Tabs
            label={text.tabs}
            value={tab}
            onChange={(tab) => setValues(tab === 'settings' ? {} : { tab }, { replace: true })}
            tabs={tabs}
          >
            {tab === 'requests' ? (
              <AppRequests id={data.app.id} access={data.app.access} />
            ) : tab === 'users' ? (
              <AppUsers app={data.app} />
            ) : (
              <Settings key={JSON.stringify(data.app)} {...data} reload={answer.reload} />
            )}
          </Tabs>
        )}
      </Content>
      {app && open === 'key' && (
        <NewKeyDialog
          app={app}
          onClose={() => setOpen(undefined)}
          onMade={(key) => {
            setOpen(undefined);
            setKey(key);
          }}
        />
      )}
      {app && key && (
        <KeyDialog
          app={app}
          value={key}
          onClose={() => {
            setKey(undefined);
            answer.reload();
          }}
        />
      )}
      {app && open === 'delete' && (
        <DeleteAppDialog
          app={app}
          onClose={() => setOpen(undefined)}
          onDeleted={() => {
            toast({ title: text.deleted(app.name) });
            void navigate('/settings/api', { replace: true });
          }}
        />
      )}
    </Page>
  );
}

/** The settings of one app, which not everyone who sees them may change. */
function Settings({ app, groups, roles, today, oauth, reload }: Answer & { reload: () => void }) {
  const text = useAppWords(app.access);
  const day = useDay();
  const { admin, may } = useUser();
  const saved = toDraft(app);
  const [draft, setDraft] = useState(saved);
  const [tried, setTried] = useState(false);
  const { busy, run, error, problem, clear } = useTask();
  const changed = !isSameDraft(draft, saved);
  const typed = useKeepTyped(changed);

  async function save() {
    setTried(true);
    if (misses(draft)) {
      return;
    }
    const reason = { text: text.reasonChange(app.name), action: text.save };
    const json = toJson(draft, admin);
    if (!(await run(() => api(`/apps/${app.id}`, { method: 'PUT', json, reason })))) {
      return;
    }
    toast({ title: text.saved });
    reload();
  }

  return (
    <div className="flex flex-col gap-8">
      {app.expired && app.lastDay && (
        <Notice tone="wait" title={text.expiredTitle}>
          {text.expiredText(day(app.lastDay))}
        </Notice>
      )}
      {app.mayManage ? (
        <>
          <KeyFacts app={app} />
          {app.access !== 'key' && <Places app={app} oauth={oauth} />}
          <AppFields
            {...{ draft, groups, roles, today, tried, error, problem }}
            onChange={setDraft}
          />
          {problem && !fieldErrors.includes(error?.code ?? '') && (
            <Notice tone="bad" title={problem} />
          )}
          <SaveBar
            changed={changed}
            busy={busy}
            onSave={save}
            onUndo={() => {
              setDraft(saved);
              setTried(false);
              clear();
            }}
          />
        </>
      ) : (
        <>
          <Notice title={may('apps.edit') ? text.locked : text.viewOnly}>
            {may('apps.edit') ? text.lockedText : text.viewOnlyText}
          </Notice>
          <KeyFacts app={app} />
          {app.access !== 'key' && <Places app={app} oauth={oauth} />}
          <Facts app={app} groups={groups} />
        </>
      )}
      {typed.question}
    </div>
  );
}

/** What someone fills in in the other app, besides the secret. */
function Places({ app, oauth }: { app: App; oauth: OAuthPlaces }) {
  const text = useWords(appWords);
  const places = [
    { name: text.clientId, value: app.id },
    ...(app.access === 'user'
      ? [{ name: text.authorizeUrl, value: oauth.authorization_endpoint }]
      : []),
    { name: text.tokenUrl, value: oauth.token_endpoint },
  ];
  return (
    <Section title={text.forOtherApp}>
      <div className="flex max-w-[760px] flex-col gap-4">
        {places.map(({ name, value }) => (
          <div key={name}>
            <h3 className="mb-1.5 font-semibold">{name}</h3>
            <Code label={text.copyOf(name)}>{value}</Code>
          </div>
        ))}
      </div>
    </Section>
  );
}

function KeyFacts({ app }: { app: App }) {
  const text = useAppWords(app.access);
  const when = useWhen();
  const { date } = useLanguage();
  return (
    <div className="max-w-[760px]">
      <Details
        items={[
          { name: text.access, value: text.accessNames[app.access] },
          app.hasSecret && {
            name: text.about,
            value: (
              <code dir="ltr" className="font-mono text-small">
                {app.shortKey}
              </code>
            ),
          },
          ...(app.oldKeyStopsAt
            ? [
                {
                  name: text.oldKey,
                  value: text.oldKeyUntil(
                    date(app.oldKeyStopsAt, { dateStyle: 'long', timeStyle: 'short' }),
                  ),
                },
              ]
            : []),
          { name: text.lastUsed, value: app.lastUsedAt ? when.moment(app.lastUsedAt) : text.never },
          { name: text.madeBy, value: <bdi>{text.madeByOn(app.maker, date(app.createdAt))}</bdi> },
        ].filter((item) => item !== false)}
      />
    </div>
  );
}

/** For someone who may look, and not change anything. */
function Facts({ app, groups }: { app: App; groups: Group[] }) {
  const text = useWords(appWords);
  const day = useDay();
  const { number, locale } = useLanguage();
  const list = new Intl.ListFormat(locale, { type: 'unit' });
  const summary = useSummary(groups);
  return (
    <Section title={text.permissions}>
      <div className="max-w-[760px]">
        <Details
          items={[
            {
              name: text.may,
              value: summary(app.permissions).map((line) => (
                <span key={line} className="block">
                  <bdi>{line}</bdi>
                </span>
              )),
            },
            ...(app.roles.length
              ? [{ name: text.roles, value: list.format(app.roles.map(({ name }) => name)) }]
              : []),
            ...(app.returnAddresses.length
              ? [{ name: text.returnAddresses, value: <bdi>{app.returnAddresses.join(', ')}</bdi> }]
              : []),
            { name: text.perMinute, value: number(app.perMinute) },
            ...(app.lastDay ? [{ name: text.lastDay, value: day(app.lastDay) }] : []),
          ]}
        />
      </div>
    </Section>
  );
}
