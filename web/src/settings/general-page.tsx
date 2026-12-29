import { Content, SettingRows } from '@vocator/ui-kit';

import { CountryRow, TimeZoneRow, useGeneral } from './general-settings.tsx';
import { SettingsPage } from './settings-pages.tsx';

export function GeneralPage() {
  const general = useGeneral();
  return (
    <SettingsPage of="general">
      <Content {...general} kind="form">
        {(data) => (
          <SettingRows>
            <TimeZoneRow data={data} reload={general.reload} />
            <CountryRow data={data} reload={general.reload} />
          </SettingRows>
        )}
      </Content>
    </SettingsPage>
  );
}
