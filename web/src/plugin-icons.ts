import {
  BrowserIcon,
  CalendarBlankIcon,
  ChartLineUpIcon,
  CoinsIcon,
  EnvelopeSimpleIcon,
  FileCsvIcon,
  FileTextIcon,
  FlowArrowIcon,
  FolderSimpleIcon,
  FunnelSimpleIcon,
  IdentificationCardIcon,
  KeyIcon,
  ListBulletsIcon,
  ListChecksIcon,
  PaletteIcon,
  PlugsIcon,
  PuzzlePieceIcon,
  TerminalWindowIcon,
  TextboxIcon,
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
  ...{ connection: PlugsIcon, campaign: FlowArrowIcon, segment: FunnelSimpleIcon },
  ...{ page: BrowserIcon, theme: PaletteIcon, field: TextboxIcon, role: IdentificationCardIcon },
  ...{
    plugin: PuzzlePieceIcon,
    folder: FolderSimpleIcon,
    score: ChartLineUpIcon,
    list: ListBulletsIcon,
    warning: WarningIcon,
  },
};
