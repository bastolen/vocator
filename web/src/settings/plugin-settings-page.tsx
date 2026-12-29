import { useParams } from 'react-router';

import { Page, useWords } from '@vocator/ui-kit';

import { PartFrame, usePluginParts } from '../plugin-parts.tsx';
import { words } from '../words.ts';
import { SettingsPage } from './settings-pages.tsx';

/** The settings of a plugin, with a tab for each of its pages. */
export function PluginSettingsPage() {
  const text = useWords(words);
  const { plugin = '', key } = useParams();
  const parts = usePluginParts('settings.page').filter(({ id }) => id.startsWith(`${plugin}:`));
  const part = key ? parts.find(({ id }) => id === `${plugin}:${key}`) : parts[0];
  if (!part) {
    return <Page title={text.noPage} back="/settings" />;
  }
  const Part = part.code?.Part;
  return (
    <SettingsPage of={`plugins/${plugin}`} intro={part.description}>
      <PartFrame key={part.id} part={part}>
        {Part && <Part />}
      </PartFrame>
    </SettingsPage>
  );
}
