import { ListChecksIcon } from '@phosphor-icons/react';

import { api, useUser } from '@vocator/plugin-kit/screen';
import { Button, Card, Content, IconTile, Notice, SettingRows, useWords } from '@vocator/ui-kit';

import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { CountryRow, DotRow, TimeZoneRow, useGeneral } from './general-settings.tsx';
import { SettingsPage } from './settings-pages.tsx';

export function GeneralPage({ reload }: { reload: () => void }) {
  const general = useGeneral();
  const { admin } = useUser();
  return (
    <SettingsPage of="general">
      {admin && <SetupGuide />}
      <Content {...general} kind="form">
        {(data) => (
          <SettingRows>
            <TimeZoneRow data={data} reload={general.reload} />
            <CountryRow data={data} reload={general.reload} />
            <DotRow
              data={data}
              reload={() => {
                general.reload();
                // Every screen has to know it too.
                reload();
              }}
            />
          </SettingRows>
        )}
      </Content>
    </SettingsPage>
  );
}

/** The only way back to the setup once it is finished. */
function SetupGuide() {
  const text = useWords(words);
  const { busy, run, problem } = useTask();
  const open = async () => {
    await api('/setup/open', { json: {} });
    location.assign('/auth/setup');
  };
  return (
    <Card quiet className="flex max-w-[748px] flex-wrap items-center gap-4">
      <IconTile icon={ListChecksIcon} />
      <div className="min-w-0 grow basis-60">
        <h2 className="text-subheading font-semibold">{text.setupGuide}</h2>
        <p className="text-text-muted">{text.setupGuideText}</p>
        {problem && <Notice tone="bad" title={problem} />}
      </div>
      <Button kind="second" busy={busy} onClick={() => run(open)}>
        {text.openSetup}
      </Button>
    </Card>
  );
}
