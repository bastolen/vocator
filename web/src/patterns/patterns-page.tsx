import { PlusIcon, SquaresFourIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import { useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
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
} from '@vocator/ui-kit';

import { BinMenu } from '../bin/bin-menu.tsx';
import { emailWords } from '../emails/words.ts';
import { usePhone } from '../use-phone.ts';
import { useWhen } from '../when.ts';
import { words } from '../words.ts';
import { CreatePattern } from './create-pattern.tsx';
import { PatternMenu } from './pattern-menu.tsx';
import type { PatternRow } from './use-patterns.ts';
import { patternWords } from './words.ts';

/** All patterns. A new one starts empty here, or with blocks that someone selects in an email. */
export function PatternsPage() {
  const text = useWords(patternWords);
  const own = useWords(words);
  const { by, someone } = useWords(emailWords);
  const { number } = useLanguage();
  const phone = usePhone();
  const when = useWhen();
  const navigate = useNavigate();
  const { may } = useUser();
  const mayEdit = may('patterns.edit');
  const patterns = useApi<PatternRow[]>('/patterns');
  const [making, setMaking] = useState(false);
  const make = (
    <Button icon={PlusIcon} onClick={() => setMaking(true)}>
      {text.newPattern}
    </Button>
  );
  const lastChange = ({ changedAt, changedBy }: PatternRow) =>
    by(when.moment(changedAt, phone), `\u2068${changedBy ?? someone}\u2069`);
  const usedIn = ({ synced, emails, pages }: PatternRow) =>
    !synced
      ? text.copies
      : [
          (emails > 0 || !pages) && text.emails(emails, number(emails)),
          pages > 0 && text.pages(pages, number(pages)),
        ]
          .filter(Boolean)
          .join(', ');
  return (
    <Page
      title={own.patterns}
      intro={phone ? undefined : text.intro}
      actions={
        <>
          {may('patterns.delete') && <BinMenu kind="pattern" />}
          {mayEdit && patterns.state !== 'empty' && make}
        </>
      }
    >
      <Content
        {...patterns}
        empty={
          <Empty dot icon={SquaresFourIcon} title={text.none} action={mayEdit && make}>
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
                      {pattern.category && <bdi className="block">{pattern.category}</bdi>}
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
                  width: '27%',
                  cell: ({ id, name }) => (
                    <TextLink alone to={`/patterns/${id}`} className="text-[15px] text-text">
                      <bdi>{name}</bdi>
                    </TextLink>
                  ),
                },
                {
                  id: 'category',
                  title: text.category,
                  width: '16%',
                  cell: ({ category }) => (
                    <bdi className="wrap-anywhere text-text-muted">{category}</bdi>
                  ),
                },
                {
                  id: 'kind',
                  title: text.kind,
                  width: '18%',
                  cell: (pattern) => <Kind {...pattern} />,
                },
                {
                  id: 'used',
                  title: text.usedIn,
                  width: '12%',
                  cell: (pattern) => <span className="text-text-muted">{usedIn(pattern)}</span>,
                },
                {
                  id: 'changed',
                  title: text.lastChanged,
                  width: '20%',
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
      {making && (
        <CreatePattern
          onClose={() => setMaking(false)}
          onMade={({ id }) => navigate(`/patterns/${id}`)}
        />
      )}
    </Page>
  );
}

/** Normal or synced, and whether there is something to publish. */
export function Kind({
  synced,
  published,
  changed,
}: Pick<PatternRow, 'synced' | 'published' | 'changed'>) {
  const text = useWords(patternWords);
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3">
      {synced ? text.synced : text.normal}
      {published && !changed ? (
        <Status tone="good">{text.live}</Status>
      ) : (
        <Status tone="draft">{published ? text.newerDraft : text.draft}</Status>
      )}
    </span>
  );
}
