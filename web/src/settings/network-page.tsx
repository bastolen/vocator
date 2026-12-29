import { useUser } from '@vocator/plugin-kit/screen';
import { Content, SettingRows } from '@vocator/ui-kit';

import { AddressesSection } from './addresses-section.tsx';
import { AllowedHostsRow, useGeneral } from './general-settings.tsx';
import { SettingsPage } from './settings-pages.tsx';

/** Who may reach Vocator, and what Vocator itself may reach. */
export function NetworkPage() {
  const { admin, may } = useUser();
  return (
    <SettingsPage of="server">
      <div className="flex flex-col gap-9">
        {may('general.view') && <Hosts />}
        {admin && <AddressesSection />}
      </div>
    </SettingsPage>
  );
}

function Hosts() {
  const general = useGeneral();
  return (
    <Content {...general} kind="form">
      {(data) => (
        <SettingRows>
          <AllowedHostsRow data={data} reload={general.reload} />
        </SettingRows>
      )}
    </Content>
  );
}
