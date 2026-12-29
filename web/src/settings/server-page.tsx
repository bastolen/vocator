import type { ReactNode } from 'react';
import { Link } from 'react-router';

import { useApi } from '@vocator/plugin-kit/screen';
import {
  Code,
  Content,
  Figure,
  Section,
  Status,
  Table,
  useLanguage,
  useWords,
  type Column,
} from '@vocator/ui-kit';

import { useWide } from '../use-phone.ts';
import { useWhen } from '../when.ts';
import { words } from '../words.ts';
import { SettingsPage, useSettings } from './settings-pages.tsx';

interface EnvSetting {
  name: string;
  secret: boolean;
  /** Nothing for a secret, which never leaves the server. */
  value: string | null;
  /** The part of the address after `/settings/`, where Vocator shows it too. */
  page: string | null;
}

interface ServerStatus {
  version: string;
  startedAt: string;
  /** The ones on a schedule. */
  commands: { all: number; never: string[]; failed: string[] };
  /** The size is in bytes. */
  database: { version: string; size: number };
  env: EnvSetting[];
  /** The command that starts Vocator with a changed .env. Nothing when Vocator does not know it. */
  applyEnv: string | null;
}

/** How the server is doing, and what is in .env. Nobody can change it here. */
export function ServerPage() {
  const text = useWords(words);
  const server = useApi<ServerStatus>('/server');
  return (
    <SettingsPage of="server">
      <Content {...server} kind="list">
        {(data) => (
          <div className="flex max-w-[1100px] flex-col gap-10">
            <Parts data={data} />
            <Section title={text.inEnvTitle} intro={text.inEnvText}>
              {data.applyEnv && <Code>{data.applyEnv}</Code>}
              <EnvTable rows={data.env} />
            </Section>
          </div>
        )}
      </Content>
    </SettingsPage>
  );
}

function Parts({ data: { version, startedAt, commands, database } }: { data: ServerStatus }) {
  const text = useWords(words);
  const { number } = useLanguage();
  const when = useWhen();
  const size = useSize();
  const { all, never, failed } = commands;
  const wrong = [
    ...failed.map((name) => text.commandDidFail(name)),
    ...never.map((name) => text.commandNeverRan(name)),
  ];
  const [first, ...others] = wrong;
  const good = <Status tone="good">{text.running}</Status>;
  return (
    <div className="grid grid-cols-3 gap-10 max-lg:gap-6 max-sm:grid-cols-1">
      <Part title="Vocator" status={good}>
        <Figure value={version} label={text.startedAt(when.moment(startedAt))} />
      </Part>
      <Part
        title={text.scheduledCommands}
        status={
          first ? (
            <Status tone="wait">{text.lookAtIt}</Status>
          ) : (
            <Status tone="good">{text.allRan}</Status>
          )
        }
      >
        <Figure
          to="/settings/server/commands"
          value={text.someOf(number(all - wrong.length), number(all))}
          label={
            first
              ? [first, others.length && text.andMore(number(others.length))]
                  .filter(Boolean)
                  .join(' ')
              : text.ranWell
          }
        />
      </Part>
      <Part title={text.database} status={good}>
        <Figure value={size(database.size)} label={`PostgreSQL ${database.version}`} />
      </Part>
    </div>
  );
}

function Part({
  title,
  status,
  children,
}: {
  title: string;
  status: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col gap-2 border-t border-line pt-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h2 className="text-base font-semibold">{title}</h2>
        {status}
      </div>
      {children}
    </section>
  );
}

function EnvTable({ rows }: { rows: EnvSetting[] }) {
  const text = useWords(words);
  const narrow = !useWide();
  const pages = useSettings().flatMap((group) => group.pages);
  /** Where it also shows, or what it is for when that is nowhere. */
  const about = ({ name, page }: EnvSetting) => {
    const what = Object.entries(text.envNames).find(([key]) => key === name)?.[1];
    if (!page) {
      return what;
    }
    const to = `/settings/${page}`;
    const info = pages.find(({ tabs }) => tabs.some((tab) => tab.to === to));
    const tab = info?.tabs.find((tab) => tab.to === to);
    if (!info || !tab) {
      return;
    }
    return <Link to={to}>{info.tabs.length > 1 ? `${info.title}, ${tab.title}` : info.title}</Link>;
  };
  const value = ({ secret, value }: EnvSetting) =>
    secret ? (
      <span className="text-text-muted">{text.setButHidden}</span>
    ) : (
      <bdi dir="ltr" className="font-mono text-small wrap-anywhere">
        {value}
      </bdi>
    );
  const columns: Column<EnvSetting>[] = [
    {
      ...{ id: 'name', title: text.setting, width: narrow ? '50%' : '34%' },
      cell: (row) => (
        <>
          <code dir="ltr" className="font-mono text-small font-semibold wrap-anywhere">
            {row.name}
          </code>
          {narrow && <p className="text-small text-text-muted">{about(row)}</p>}
        </>
      ),
    },
    { id: 'value', title: text.value, cell: value },
    ...(narrow ? [] : [{ id: 'about', title: text.whereToFind, cell: about }]),
  ];
  return <Table label={text.inEnvTitle} columns={columns} rows={rows} rowId={({ name }) => name} />;
}

/** Writes a size in the language of whoever looks, such as "1.8 GB". */
function useSize() {
  const { locale } = useLanguage();
  return (bytes: number) => {
    const units = ['megabyte', 'gigabyte', 'terabyte'] as const;
    const step = Math.min(Math.max(Math.floor(Math.log10(bytes) / 3) - 2, 0), units.length - 1);
    return new Intl.NumberFormat(locale, {
      style: 'unit',
      unit: units[step],
      maximumFractionDigits: 1,
    }).format(bytes / 1000 ** (step + 2));
  };
}
