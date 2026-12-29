import { Content, SettingRows, useWords } from '@vocator/ui-kit';

import { words } from '../words.ts';
import { FormWebsitesRow, useGeneral } from './general-settings.tsx';
import { SettingsPage } from './settings-pages.tsx';

/** What counts for all forms. The forms themselves are under Content. */
export function FormSettingsPage() {
  const text = useWords(words);
  const general = useGeneral();
  return (
    <SettingsPage of="websites" intro={text.formSettingsIntro}>
      <Content {...general} kind="form">
        {(data) => (
          <SettingRows>
            <FormWebsitesRow data={data} reload={general.reload} />
          </SettingRows>
        )}
      </Content>
    </SettingsPage>
  );
}
