import { CopyIcon } from '@phosphor-icons/react';

import { useApi } from '@vocator/plugin-kit/screen';
import {
  Content,
  IconButton,
  Section,
  Status,
  Table,
  toast,
  useLanguage,
  useWords,
  type Column,
} from '@vocator/ui-kit';

import { useCommand } from '../terminal.ts';
import { useWide } from '../use-phone.ts';
import { useWhen } from '../when.ts';
import { words } from '../words.ts';
import { SettingsPage } from './settings-pages.tsx';

interface Command {
  name: string;
  scheduled: boolean;
  description: string;
  descriptions: Record<string, string>;
  last: {
    startedAt: string;
    running: boolean;
    /** In milliseconds. Nothing while it runs, and after a crash. */
    took: number | null;
    failed: boolean;
  } | null;
}

/** What people can run on the server, and when that happened last. Nobody can start one here. */
export function CommandsPage() {
  const text = useWords(words);
  const commands = useApi<Command[]>('/commands');
  return (
    <SettingsPage of="server" intro={text.commandsIntro}>
      <Content {...commands} kind="list">
        {(all) => (
          <div className="flex flex-col gap-10">
            <Section title={text.onSchedule} intro={text.onScheduleText}>
              <CommandTable
                label={text.onSchedule}
                commands={all.filter(({ scheduled }) => scheduled)}
              />
            </Section>
            <Section title={text.byHand} intro={text.byHandText}>
              <CommandTable
                label={text.byHand}
                commands={all.filter(({ scheduled }) => !scheduled)}
              />
            </Section>
          </div>
        )}
      </Content>
    </SettingsPage>
  );
}

function CommandTable({ label, commands }: { label: string; commands: Command[] }) {
  const text = useWords(words);
  /** Four columns do not fit next to the menu then. */
  const narrow = !useWide();
  const { language } = useLanguage();
  const describe = ({ descriptions, description }: Command) =>
    descriptions[language] ?? description;
  const columns: Column<Command>[] = [
    {
      ...{ id: 'command', title: text.command, width: narrow ? '60%' : '27%' },
      cell: (command) => (
        <>
          <CommandName name={command.name} />
          {narrow && <p className="text-small text-text-muted">{describe(command)}</p>}
        </>
      ),
    },
    { id: 'does', title: text.whatItDoes, cell: describe },
    {
      ...{ id: 'last', title: text.lastRun, width: narrow ? '40%' : '17%' },
      cell: ({ last }) => (
        <>
          <LastRun last={last} />
          {narrow && last && (
            <p className="text-small text-text-muted">
              <Took last={last} />
            </p>
          )}
        </>
      ),
    },
    {
      ...{ id: 'took', title: text.took, width: '17%' },
      cell: ({ last }) => last && <Took last={last} />,
    },
  ];
  return (
    <Table
      label={label}
      columns={narrow ? columns.filter(({ id }) => id === 'command' || id === 'last') : columns}
      rows={commands}
      rowId={({ name }) => name}
    />
  );
}

function CommandName({ name }: { name: string }) {
  const text = useWords(words);
  const command = useCommand()(name);
  async function copy() {
    await navigator.clipboard.writeText(command);
    toast({ title: text.commandCopied, detail: command });
  }
  return (
    <span className="flex items-center gap-1">
      <code dir="ltr" className="font-mono text-small break-words">
        {name}
      </code>
      <IconButton icon={CopyIcon} label={text.copyCommand(command)} onClick={copy} />
    </span>
  );
}

function LastRun({ last }: Pick<Command, 'last'>) {
  const text = useWords(words);
  const when = useWhen();
  if (!last) {
    return <span className="text-text-muted">{text.neverRun}</span>;
  }
  return (
    <span className="flex flex-wrap items-center gap-x-3">
      <time dateTime={last.startedAt}>{when.moment(last.startedAt)}</time>
      {last.failed && <Status tone="bad">{text.commandFailed}</Status>}
    </span>
  );
}

function Took({ last }: { last: NonNullable<Command['last']> }) {
  const text = useWords(words);
  const { date } = useLanguage();
  const duration = useDuration();
  if (!last.running) {
    return last.took !== null && duration(last.took);
  }
  const start = new Date(last.startedAt);
  const isToday = start.toDateString() === new Date().toDateString();
  return text.runningSince(
    date(start, {
      ...(!isToday && { day: 'numeric', month: 'long' }),
      hour: 'numeric',
      minute: '2-digit',
    }),
  );
}

/** Writes how long something took: "9 seconds" or "2 hours, 5 minutes". */
function useDuration() {
  const text = useWords(words);
  const { locale } = useLanguage();
  const write = new Intl.DurationFormat(locale, { style: 'long' });
  return (milliseconds: number) => {
    const all = Math.round(milliseconds / 1000);
    if (all < 1) {
      return text.underOneSecond;
    }
    const [hours, minutes, seconds] = [Math.floor(all / 3600), Math.floor(all / 60) % 60, all % 60];
    return write.format(hours ? { hours, minutes } : { minutes, seconds });
  };
}
