import { PlusIcon, PuzzlePieceIcon } from '@phosphor-icons/react';
import { use, useState } from 'react';

import { useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Code,
  Dialog,
  Empty,
  IconTile,
  Notice,
  Status,
  TextLink,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import type { Plugin } from '../app.tsx';
import { usePluginSettings } from '../plugin-parts.tsx';
import { TerminalContext, useCommand } from '../terminal.ts';
import { words } from '../words.ts';
import { SettingsPage } from './settings-pages.tsx';

export function PluginsPage({ plugins }: { plugins: Plugin[] }) {
  const text = useWords(words);
  const { admin } = useUser();
  const [adding, setAdding] = useState(false);
  const close = () => setAdding(false);
  const whole = useCommand();
  const { restart } = use(TerminalContext);
  const install = [whole('plugin:add <name>'), whole('database:migrate'), restart]
    .filter(Boolean)
    .join('\n');
  return (
    <SettingsPage
      of="plugins"
      intro={text.pluginsIntro}
      actions={
        admin && (
          <Button icon={PlusIcon} onClick={() => setAdding(true)}>
            {text.installPlugin}
          </Button>
        )
      }
    >
      {plugins
        .filter(({ error }) => error)
        .map(({ packageName, title, error }) => (
          <Notice key={packageName} tone="bad" title={text.didNotStart(title)}>
            {error}
          </Notice>
        ))}
      {plugins.length === 0 ? (
        <Empty icon={PuzzlePieceIcon} title={text.noPlugins}>
          {text.noPluginsText}
        </Empty>
      ) : (
        <ul className="divide-y divide-line">
          {plugins.map((plugin) => (
            <PluginRow key={plugin.packageName} plugin={plugin} />
          ))}
        </ul>
      )}
      <Dialog
        large
        open={adding}
        onClose={close}
        title={text.installPlugin}
        intro={`${text.installPluginText}${restart ? '' : ` ${text.thenRestart}`}`}
        actions={<Button onClick={close}>{text.done}</Button>}
      >
        <Code>{install}</Code>
      </Dialog>
    </SettingsPage>
  );
}

/** One plugin in the list, with what it adds and whether it works. */
function PluginRow({ plugin }: { plugin: Plugin }) {
  const text = useWords(words);
  const { number, locale } = useLanguage();
  const { id, title, version, description, permissions, error, screen, blocks } = plugin;
  const websites = new Set(
    blocks.flatMap(({ websites: { data, frames } }) => [...data, ...frames]),
  );
  const hasSettings = usePluginSettings().some((one) => one.id === id);
  const adds = [
    screen && text.oneMenuItem,
    permissions.length > 0 && text.permissions(permissions.length, number(permissions.length)),
  ].filter(Boolean);
  return (
    <li className="grid grid-cols-[56px_minmax(0,1fr)_auto] items-center gap-x-5 gap-y-1 py-[22px] first:pt-3 lg:grid-cols-[56px_minmax(0,1fr)_minmax(0,1fr)_auto]">
      <IconTile icon={PuzzlePieceIcon} tone={error ? 'quiet' : 'wine'} size={56} />
      <div className="min-w-0">
        <h2 className="text-[17px] leading-6 font-semibold">
          {screen && !error ? (
            <TextLink to={`/plugins/${id}`} alone className="text-text">
              <bdi>{title}</bdi>
            </TextLink>
          ) : (
            <bdi>{title}</bdi>
          )}{' '}
          <span className="ms-1 text-small font-normal text-text-muted">{version}</span>
        </h2>
        {description && (
          <p className="text-[15px] leading-[22px] text-text-muted">
            <bdi>{description}</bdi>
          </p>
        )}
        {websites.size > 0 && (
          <p className="mt-1 text-small wrap-anywhere text-text-muted">
            {text.websitesOf(
              new Intl.ListFormat(locale).format(
                [...websites].map((website) => website.replace('https://', '')),
              ),
            )}
          </p>
        )}
      </div>
      <div className="max-lg:col-start-2 max-lg:row-start-2">
        {adds.length > 0 && (
          <>
            <p className="text-small text-text-muted">{text.adds}</p>
            <p>{adds.join(', ')}</p>
          </>
        )}
        {hasSettings && <TextLink to={`/settings/plugins/${id}`}>{text.itsSettings}</TextLink>}
      </div>
      <div className="max-lg:col-start-3 max-lg:row-start-1">
        {error && <Status tone="bad">{text.stateBroken}</Status>}
      </div>
    </li>
  );
}
