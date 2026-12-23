import { PuzzlePieceIcon } from '@phosphor-icons/react'
import {
  Code,
  Empty,
  IconTile,
  List,
  ListItem,
  Notice,
  Page,
  Section,
  Status,
  useWords,
} from '@vocator/ui-kit'
import type { Plugin } from './app.tsx'
import { words } from './words.ts'

export function PluginsPage({ plugins }: { plugins: Plugin[] }) {
  const text = useWords(words)
  return (
    <Page title={text.plugins} intro={text.pluginsIntro}>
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
        <List>
          {plugins.map(({ packageName, version, id, title, error, screen }) => (
            <ListItem
              key={packageName}
              before={<IconTile icon={PuzzlePieceIcon} />}
              title={title}
              detail={`${packageName} ${version}`}
              after={
                error ? (
                  <Status tone="bad">{text.stateBroken}</Status>
                ) : (
                  <Status tone="good">{text.stateWorks}</Status>
                )
              }
              to={screen && !error ? `/plugins/${id}` : undefined}
            />
          ))}
        </List>
      )}
      <Section title={text.addPlugin} intro={text.addPluginText}>
        <Code>
          {'docker compose exec vocator vocator plugin add <name>\ndocker compose restart vocator'}
        </Code>
      </Section>
    </Page>
  )
}
