import {
  DotsThreeIcon,
  KeyIcon,
  PencilSimpleIcon,
  WebhooksLogoIcon,
  PlusIcon,
  TrashIcon,
} from '@phosphor-icons/react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';

import { useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Avatar,
  Button,
  Code,
  Content,
  Empty,
  IconButton,
  List,
  ListItem,
  Menu,
  Section,
  Status,
  Table,
  TextLink,
  toast,
  useLanguage,
  useWords,
  type MenuItem,
} from '@vocator/ui-kit';

import type { Group } from '../settings/roles-page.tsx';
import { SettingsPage } from '../settings/settings-pages.tsx';
import { useWide } from '../use-phone.ts';
import { useWhen } from '../when.ts';
import { useDay, useSummary, type App } from './apps.ts';
import { DeleteAppDialog, KeyDialog, NewKeyDialog } from './key-dialogs.tsx';
import { appWords } from './words.ts';

interface Answer {
  apps: App[];
  groups: Group[];
  today: string;
  /** Where the API is. */
  address: string;
}

type Task = { kind: 'key' | 'delete'; app: App } | { kind: 'made'; app: App; key: string };

const documentation = 'https://docs.vocator.app/api/start/';

/** Everything outside Vocator that can use its data. */
export function AppsPage() {
  const text = useWords(appWords);
  const navigate = useNavigate();
  const { may } = useUser();
  const answer = useApi<Answer>('/apps');
  const isEmpty = answer.state === 'ready' && !answer.data?.apps.length;
  const add = may('apps.edit') && (
    <Button icon={PlusIcon} onClick={() => navigate('/settings/api/new')}>
      {text.newApp}
    </Button>
  );
  return (
    <SettingsPage of="api" intro={text.intro} actions={!isEmpty && add}>
      <Content
        {...answer}
        state={isEmpty ? 'empty' : answer.state}
        empty={
          <Empty icon={WebhooksLogoIcon} title={text.none} action={add}>
            {text.noneText}
          </Empty>
        }
      >
        {({ apps, groups }) => <Apps apps={apps} groups={groups} reload={answer.reload} />}
      </Content>
      {answer.data && (
        <Section
          title={text.address}
          intro={
            <TextLink to={documentation} target="_blank" rel="noreferrer">
              {text.documentation}
            </TextLink>
          }
        >
          <div className="max-w-[680px]">
            <Code>{answer.data.address}</Code>
          </div>
        </Section>
      )}
    </SettingsPage>
  );
}

const sorts = ['name', 'access', 'used', 'maker'] as const;
type Sort = (typeof sorts)[number];

/** The order is in the address, such as `?sort=-used`. */
function useOrder() {
  const { locale } = useLanguage();
  const [values, setValues] = useSearchParams();
  const written = values.get('sort') ?? 'name';
  const down = written.startsWith('-');
  const id: Sort = sorts.find((one) => one === written.replace('-', '')) ?? 'name';
  const valueOf = (app: App) =>
    ({ name: app.name, access: app.access, used: app.lastUsedAt ?? '', maker: app.maker })[id];
  return {
    sort: { id, down },
    onSort: (sort: { id: string; down: boolean }) =>
      setValues(
        (values) => {
          const next = `${sort.down ? '-' : ''}${sort.id}`;
          if (next === 'name') {
            values.delete('sort');
          } else {
            values.set('sort', next);
          }
          return values;
        },
        { replace: true },
      ),
    inOrder: (apps: App[]) => {
      const sorted = apps.toSorted((one, other) =>
        valueOf(one).localeCompare(valueOf(other), locale, { numeric: true }),
      );
      return down ? sorted.toReversed() : sorted;
    },
  };
}

function Apps({ apps, groups, reload }: { apps: App[]; groups: Group[]; reload: () => void }) {
  const text = useWords(appWords);
  const navigate = useNavigate();
  const { may } = useUser();
  const wide = useWide();
  const when = useWhen();
  const summary = useSummary(groups);
  const { sort, onSort, inOrder } = useOrder();
  const [task, setTask] = useState<Task>();
  const done = () => setTask(undefined);

  function actions(app: App): MenuItem[] {
    const path = `/settings/api/${app.id}`;
    const items: MenuItem[] = [
      {
        label: app.mayManage ? text.settings : text.open,
        icon: PencilSimpleIcon,
        onSelect: () => navigate(path),
      },
    ];
    if (app.mayManage && app.hasSecret) {
      const label = app.access === 'key' ? text.newKey : text.oauth.newKey;
      items.push({ label, icon: KeyIcon, onSelect: () => setTask({ kind: 'key', app }) });
    }
    if (may('apps.delete')) {
      items.push('divider', {
        ...{ label: text.delete, icon: TrashIcon, danger: true },
        onSelect: () => setTask({ kind: 'delete', app }),
      });
    }
    return items;
  }
  const menu = (app: App) => (
    <Menu
      align="end"
      items={actions(app)}
      trigger={(open) => (
        <IconButton {...open} icon={DotsThreeIcon} label={text.moreFor(app.name)} />
      )}
    />
  );
  const used = (app: App) =>
    app.lastUsedAt ? (
      <time dateTime={app.lastUsedAt}>{when.moment(app.lastUsedAt, !wide)}</time>
    ) : (
      text.never
    );

  return (
    <div className="flex flex-col gap-3">
      {wide ? (
        <Table
          roomy
          label={text.title}
          rows={inOrder(apps)}
          rowId={({ id }) => id}
          rowLabel={({ name }) => name}
          sort={sort}
          onSort={onSort}
          columns={[
            {
              ...{ id: 'name', title: text.name, width: '22%', sortable: true },
              cell: (app) => (
                <span className="flex flex-col items-start">
                  <AppLink app={app} />
                  <Marks app={app} />
                </span>
              ),
            },
            {
              ...{ id: 'may', title: text.may, width: '25%' },
              cell: (app) =>
                summary(app.permissions).map((line) => (
                  <span key={line} className="block">
                    <bdi>{line}</bdi>
                  </span>
                )),
            },
            {
              ...{ id: 'access', title: text.access, width: '17%', sortable: true },
              cell: (app) => <Way app={app} />,
            },
            {
              ...{ id: 'used', title: text.lastUsed, width: '15%', sortable: true },
              cell: (app) => <span className="text-text-muted">{used(app)}</span>,
            },
            {
              ...{ id: 'maker', title: text.madeBy, width: '15%', sortable: true },
              cell: ({ maker }) => (
                <span className="flex items-center gap-2">
                  <Avatar name={maker} size={26} />
                  <bdi>{maker}</bdi>
                </span>
              ),
            },
            { ...{ id: 'more', title: text.actions, hideTitle: true, width: '6%' }, cell: menu },
          ]}
        />
      ) : (
        <List>
          {inOrder(apps).map((app) => (
            <ListItem
              key={app.id}
              title={<AppLink app={app} />}
              detail={
                <>
                  <Marks app={app} />
                  <span className="block">
                    <bdi>{summary(app.permissions).join(' · ')}</bdi>
                  </span>
                  <span className="block">
                    <Way app={app} />
                  </span>
                  <span className="block">
                    {text.lastUsed}: {used(app)}
                  </span>
                </>
              }
              after={menu(app)}
            />
          ))}
        </List>
      )}
      <p className="text-text-muted">{text.keyOnce}</p>
      {task?.kind === 'key' && (
        <NewKeyDialog
          app={task.app}
          onClose={done}
          onMade={(key) => {
            setTask({ kind: 'made', app: task.app, key });
            reload();
          }}
        />
      )}
      {task?.kind === 'made' && <KeyDialog app={task.app} value={task.key} onClose={done} />}
      {task?.kind === 'delete' && (
        <DeleteAppDialog
          app={task.app}
          onClose={done}
          onDeleted={() => {
            done();
            reload();
            toast({ title: text.deleted(task.app.name) });
          }}
        />
      )}
    </div>
  );
}

function AppLink({ app }: { app: App }) {
  return (
    <Link
      to={`/settings/api/${app.id}`}
      className="rounded-tag font-semibold break-words text-text no-underline hover:underline"
    >
      <bdi>{app.name}</bdi>
    </Link>
  );
}

/** A key or OAuth, and for how many people it works. */
function Way({ app }: { app: App }) {
  const text = useWords(appWords);
  return (
    <>
      {text.accessNames[app.access]}
      {app.access === 'user' && (
        <span className="block text-text-muted">{text.userCount(app.users)}</span>
      )}
    </>
  );
}

/** What someone should know about an app before anything else. */
export function Marks({ app }: { app: App }) {
  const text = useWords(appWords);
  const day = useDay();
  if (app.expired) {
    return <Status tone="bad">{text.expired}</Status>;
  }
  return (
    <>
      {app.lastDay && <Status tone="wait">{text.expires(day(app.lastDay))}</Status>}
      {app.unused && <Status tone="quiet">{text.unused}</Status>}
    </>
  );
}
