import { SquaresFourIcon } from '@phosphor-icons/react'
import { useApi } from '@vocator/plugin-kit/screen'
import {
  Content,
  Empty,
  List,
  ListItem,
  Page,
  Status,
  Table,
  TextLink,
  useLanguage,
  useWords,
} from '@vocator/ui-kit'
import { emailWords } from '../emails/words.ts'
import { usePhone } from '../use-phone.ts'
import { useWhen } from '../when.ts'
import { words } from '../words.ts'
import { PatternMenu } from './pattern-menu.tsx'
import type { PatternRow } from './use-patterns.ts'
import { patternWords } from './words.ts'

/** All patterns. Making one starts in an email, where the blocks are. */
export function PatternsPage() {
  const text = useWords(patternWords)
  const own = useWords(words)
  const { by, someone } = useWords(emailWords)
  const { number } = useLanguage()
  const phone = usePhone()
  const when = useWhen()
  const patterns = useApi<PatternRow[]>('/patterns')
  const lastChange = ({ changedAt, changedBy }: PatternRow) =>
    by(when.moment(changedAt, phone), `\u2068${changedBy ?? someone}\u2069`)
  const usedIn = ({ synced, emails }: PatternRow) =>
    synced ? text.emails(emails, number(emails)) : text.copies
  return (
    <Page title={own.patterns} intro={phone ? undefined : text.intro}>
      <Content
        {...patterns}
        empty={
          <Empty icon={SquaresFourIcon} title={text.none}>
            {text.noneText}
          </Empty>
        }
      >
        {(rows) =>
          phone ? (
            <List>
              {rows.map((pattern) => (
                <ListItem
                  key={pattern.id}
                  to={`/patterns/${pattern.id}`}
                  title={pattern.name}
                  detail={
                    <>
                      <Kind {...pattern} />
                      {pattern.synced && <span className="block">{usedIn(pattern)}</span>}
                    </>
                  }
                />
              ))}
            </List>
          ) : (
            <Table
              label={own.patterns}
              rows={rows}
              rowId={({ id }) => id}
              columns={[
                {
                  id: 'name',
                  title: text.name,
                  width: '32%',
                  cell: ({ id, name }) => (
                    <TextLink alone to={`/patterns/${id}`} className="text-[15px] text-text">
                      <bdi>{name}</bdi>
                    </TextLink>
                  ),
                },
                {
                  id: 'kind',
                  title: text.kind,
                  width: '20%',
                  cell: (pattern) => <Kind {...pattern} />,
                },
                {
                  id: 'used',
                  title: text.usedIn,
                  width: '16%',
                  cell: (pattern) => <span className="text-text-muted">{usedIn(pattern)}</span>,
                },
                {
                  id: 'changed',
                  title: text.lastChanged,
                  width: '25%',
                  cell: (pattern) => <span className="text-text-muted">{lastChange(pattern)}</span>,
                },
                {
                  id: 'more',
                  title: own.actions,
                  hideTitle: true,
                  width: '7%',
                  cell: (pattern) => (
                    <PatternMenu
                      pattern={pattern}
                      onRenamed={patterns.reload}
                      onDeleted={patterns.reload}
                    />
                  ),
                },
              ]}
            />
          )
        }
      </Content>
    </Page>
  )
}

/** Normal or synced, and whether a synced one still has to be published. */
export function Kind({ synced, changed }: Pick<PatternRow, 'synced' | 'changed'>) {
  const text = useWords(patternWords)
  if (!synced) return <span>{text.normal}</span>
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3">
      {text.synced}
      {changed ? (
        <Status tone="draft">{text.newerDraft}</Status>
      ) : (
        <Status tone="good">{text.live}</Status>
      )}
    </span>
  )
}
