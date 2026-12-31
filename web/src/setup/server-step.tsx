import {
  ArrowClockwiseIcon,
  EnvelopeSimpleIcon,
  GlobeIcon,
  NetworkIcon,
  PuzzlePieceIcon,
} from '@phosphor-icons/react';
import { useState, type ReactNode } from 'react';

import { api, useApi } from '@vocator/plugin-kit/screen';
import {
  Button,
  ChoiceField,
  Code,
  Content,
  Field,
  IconTile,
  Notice,
  Section,
  Status,
  toast,
  useLanguage,
  useWords,
  type StatusProps,
} from '@vocator/ui-kit';

import {
  dailyCount,
  frequentCount,
  isCrontabFolder,
  timesPerHour,
  writeCrontab,
} from '../../../server/src/crontab.ts';
import type { AddedCheck } from '../../../server/src/setup.ts';
import { isolate } from '../activity-sentence.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { SetupButtons, setupForm, SetupLayout } from './layout.tsx';

interface Check {
  publicUrl: string;
  address: string | null;
  sender: {
    address: string;
    service: { title: string; titles?: Record<string, string> };
  } | null;
  /** What goes in front of the name of a command in a crontab. */
  scheduled: string;
  /** Nothing in Docker, where Vocator cannot see it. */
  folder: string | null;
  /** What plugins looked at. */
  added: AddedCheck[];
}

/** The last step. It changes nothing, and never keeps someone from finishing. */
export function ServerStep({ onDone }: { onDone: () => void }) {
  const text = useWords(words);
  const loaded = useApi<Check>('/setup/check');
  const [newer, setNewer] = useState<Check>();
  const finishing = useTask();
  const checking = useTask();
  const problem = finishing.problem ?? checking.problem;

  const finish = async () => {
    await api('/setup/finish', { json: {} });
    onDone();
  };
  const checkAgain = async () => {
    setNewer(await api<Check>('/setup/check'));
    toast({ title: text.checkedAgain });
  };
  return (
    <SetupLayout dot="done" title={text.setupStep.server} intro={text.serverCheckText}>
      <div className={setupForm}>
        <Content {...loaded} kind="form">
          {(first) => (
            <div className="flex flex-col gap-10">
              <Checks check={newer ?? first} />
              <ScheduledCommands {...first} />
            </div>
          )}
        </Content>
        {problem && <Notice tone="bad" title={problem} />}
        <SetupButtons>
          <Button size="large" busy={finishing.busy} onClick={() => finishing.run(finish)}>
            {text.finishSetup}
          </Button>
          <Button
            size="large"
            kind="second"
            icon={ArrowClockwiseIcon}
            busy={checking.busy}
            onClick={() => checking.run(checkAgain)}
          >
            {text.checkAgain}
          </Button>
        </SetupButtons>
      </div>
    </SetupLayout>
  );
}

/** The address is right when people open that one, with https or on this computer. */
function Checks({ check: { publicUrl, address, sender, added } }: { check: Check }) {
  const text = useWords(words);
  const { language } = useLanguage();
  const known = new URL(publicUrl);
  const isOther = known.origin !== location.origin;
  const isLocal = /^(localhost|127\.0\.0\.1|\[::1\]|.*\.localhost)$/.test(known.hostname);
  const isOpen = known.protocol !== 'https:' && !isLocal;
  const service = sender && (sender.service.titles?.[language] ?? sender.service.title);
  return (
    <ul className="flex flex-col divide-y divide-line">
      <Row icon={GlobeIcon} title={text.checkAddress} state={isOther || isOpen ? 'wait' : 'good'}>
        {isOther
          ? text.checkOtherAddress(isolate(publicUrl), isolate(location.origin))
          : isOpen
            ? text.checkNoHttps(isolate(publicUrl))
            : isolate(publicUrl)}
      </Row>
      <Row icon={NetworkIcon} title={text.checkIp} state={address ? 'good' : 'wait'}>
        {address ? text.checkIpText(isolate(address)) : text.checkNoIp}
      </Row>
      <Row icon={EnvelopeSimpleIcon} title={text.checkEmail} state={sender ? 'good' : 'draft'}>
        {sender && service
          ? text.checkEmailText(service, isolate(sender.address))
          : text.checkNoEmail}
      </Row>
      {added.map(({ id, fine, title, titles, text, texts }) => (
        <Row
          key={id}
          icon={PuzzlePieceIcon}
          title={titles?.[language] ?? title}
          state={fine ? 'good' : 'wait'}
        >
          {texts?.[language] ?? text}
        </Row>
      ))}
    </ul>
  );
}

function Row({
  icon,
  title,
  state,
  children,
}: {
  icon: typeof GlobeIcon;
  title: string;
  state: Extract<StatusProps['tone'], 'good' | 'wait' | 'draft'>;
  children: ReactNode;
}) {
  const text = useWords(words);
  const says = { good: text.checkFine, wait: text.checkLook, draft: text.checkOpen };
  return (
    <li className="flex items-center gap-3.5 py-3 max-sm:items-start">
      <IconTile icon={icon} />
      <div className="flex min-w-0 grow items-center gap-x-4 gap-y-1 max-sm:flex-col max-sm:items-start">
        <div className="min-w-0 grow">
          <p className="font-semibold">{title}</p>
          <p className="text-small break-words text-text-muted">{children}</p>
        </div>
        <Status tone={state}>{says[state]}</Status>
      </div>
    </li>
  );
}

function ScheduledCommands({ scheduled, folder: known }: Pick<Check, 'scheduled' | 'folder'>) {
  const text = useWords(words);
  const [folder, setFolder] = useState(known ?? '');
  const [times, setTimes] = useState(12);
  const inDocker = known === null;
  const typed = folder.trim();
  const isRight = isCrontabFolder(typed);
  const [before, after] = text.crontabOpen(inDocker);
  return (
    <Section
      title={text.scheduledCommands}
      intro={
        inDocker
          ? `${text.scheduledCommandsText} ${text.scheduledCommandsDone}`
          : text.scheduledCommandsText
      }
    >
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field
          label={text.serverFolder}
          hint={inDocker ? text.serverFolderDockerHint : text.serverFolderHint}
          error={typed && !isRight ? text.serverFolderWrong : undefined}
          placeholder="/opt/vocator"
          dir="ltr"
          autoComplete="off"
          spellCheck={false}
          value={folder}
          onChange={({ target }) => setFolder(target.value)}
        />
        <ChoiceField
          label={text.timesPerHour}
          hint={text.timesPerHourHint(frequentCount, dailyCount)}
          value={String(times)}
          options={timesPerHour.map((times) => ({
            value: String(times),
            label: text.timesPerHourChoice(times),
          }))}
          onChange={(value) => setTimes(Number(value))}
        />
      </div>
      {isRight ? (
        <>
          <ol className="flex list-decimal flex-col gap-1 ps-5">
            <li>{text.crontabCopy}</li>
            <li>
              {before}
              <code dir="ltr" className="font-mono text-small">
                crontab -e
              </code>
              {after}
            </li>
            <li>{text.crontabPaste}</li>
          </ol>
          <Code stacked lines={text.crontabLines} label={text.copyLines}>
            {writeCrontab({ folder: typed, times, start: scheduled })}
          </Code>
        </>
      ) : (
        <p className="text-text-muted">{text.serverFolderFirst}</p>
      )}
    </Section>
  );
}
