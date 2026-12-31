import {
  CalendarBlankIcon,
  CoinsIcon,
  EnvelopeSimpleIcon,
  FileCsvIcon,
  FileTextIcon,
  FlowArrowIcon,
  KeyIcon,
  ListChecksIcon,
  PlugsIcon,
  TerminalWindowIcon,
  UsersIcon,
  WarningIcon,
} from '@phosphor-icons/react';

import type { AttentionIcon } from '@vocator/plugin-kit/server';
import type { Icon } from '@vocator/ui-kit';

/** The icons that a plugin can choose from its server part. */
export const pluginIcons: Record<AttentionIcon, Icon> = {
  ...{ command: TerminalWindowIcon, import: FileCsvIcon, file: FileTextIcon, people: UsersIcon },
  form: ListChecksIcon,
  ...{ email: EnvelopeSimpleIcon, key: KeyIcon, money: CoinsIcon, calendar: CalendarBlankIcon },
  ...{ connection: PlugsIcon, campaign: FlowArrowIcon, warning: WarningIcon },
};
