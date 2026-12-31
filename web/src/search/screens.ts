import { useUser } from '@vocator/plugin-kit/screen';
import { useWords, type Icon } from '@vocator/ui-kit';

import { noticed } from '../../../server/src/tracking-place.ts';
import { mailWords } from '../settings/mail-words.ts';
import { useAccountPage, useSettings } from '../settings/settings-pages.tsx';
import { numbers } from '../settings/tracking-settings.tsx';
import { trackingWords } from '../settings/tracking-words.ts';
import { words } from '../words.ts';
import { findWords } from './words.ts';

export interface Screen {
  to: string;
  title: string;
  detail?: string;
  icon: Icon;
}

/** The names of settings on each screen, for who may see them. Someone can search for those too. */
function useNames(): Record<string, (string | false)[]> {
  const text = useWords(words);
  const mail = useWords(mailWords);
  const tracking = useWords(trackingWords);
  const { admin, may } = useUser();
  const maySeeMail = may('mail.view');
  const maySeeGeneral = may('general.view');
  return {
    '/settings/account': [
      ...[text.name, text.email, text.password, text.connectedApps],
      ...[text.display, text.showDot],
    ],
    '/settings/account/security': [
      ...[text.secondStep, text.app, text.emailCodes, text.backupCodes],
      ...[text.passkeys, text.devices],
    ],
    '/settings/general': [text.timeZone, text.defaultCountry, text.dot],
    '/settings/server': [text.scheduledCommands, text.database, text.inEnvTitle],
    '/settings/server/commands': [text.onSchedule, text.byHand],
    '/settings/server/network': [
      maySeeGeneral && text.allowedHosts,
      ...(admin ? [text.onlyListed, text.sourceLabel] : []),
    ],
    '/settings/email': [mail.senders, mail.services],
    '/settings/email/defaults': [
      ...(maySeeMail
        ? [
            ...[mail.defaultSender, text.mailPace, text.mailLimit],
            ...[text.following, text.opens, text.clicksNew],
          ]
        : []),
      maySeeGeneral && text.unsubscribeLines,
    ],
    '/settings/email/test-mode': [text.testAddresses, text.testData],
    '/settings/websites': [
      ...[tracking.on, tracking.websites, tracking.automatic, tracking.mode, tracking.events],
      ...noticed.map((key) => tracking[key]),
      tracking.ignored,
      ...numbers.map((key) => tracking[key]),
      ...[tracking.pagesAddress, tracking.tagManager, tracking.code, tracking.views],
    ],
    '/settings/websites/forms': [text.formWebsites],
  };
}

/** The screens of the settings that this person may open, and each setting on them. */
export function useSettingScreens() {
  const own = useWords(findWords);
  const text = useWords(words);
  const pages = [useAccountPage(), ...useSettings().flatMap((group) => group.pages)];
  const names = useNames();
  const screens: Screen[] = [];
  const settings: Screen[] = [];
  for (const { title: page, icon, tabs } of pages) {
    for (const { to, title } of tabs) {
      const isPage = title === page;
      screens.push({ to, title, icon, detail: isPage ? text.settings : own.inSettings(page) });
      const detail = own.inSettings(isPage ? page : `${page}, ${title}`);
      for (const name of names[to] ?? []) {
        if (name && name !== title) {
          settings.push({ to, title: name, icon, detail });
        }
      }
    }
  }
  return [...screens, ...settings];
}
