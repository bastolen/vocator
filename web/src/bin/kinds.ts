import { useUser } from '@vocator/plugin-kit/screen';

import { usePluginBinKinds } from '../plugin-parts.tsx';

/** Whether there is something that this person may restore, so they see the page of the bin. */
export function useMaySeeBin() {
  const { may } = useUser();
  const ofPlugins = usePluginBinKinds();
  // `emails.delete` is also for the library, and `emails.edit` is for the templates that someone made themselves.
  return (
    [
      ...['emails.delete', 'emails.edit', 'forms.delete', 'pages.delete', 'campaigns.delete'],
      ...['segments.delete', 'patterns.delete', 'themes.manage', 'fields.delete'],
    ].some(may) || ofPlugins.some(({ permission }) => may(permission))
  );
}
