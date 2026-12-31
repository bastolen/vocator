import { ChartLineUpIcon, PlusIcon } from '@phosphor-icons/react';

import { useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  Empty,
  List,
  ListItem,
  Page,
  Table,
  TextLink,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { useOpenOver } from '../over.ts';
import { usePhone } from '../use-phone.ts';
import { words } from '../words.ts';
import { ScoreMenu } from './score-menu.tsx';
import { useShownTitle, type Score } from './use-scores.ts';
import { scoreWords } from './words.ts';

export function ScoresPage() {
  const text = useWords(scoreWords);
  const own = useWords(words);
  const { locale } = useLanguage();
  const phone = usePhone();
  const openOver = useOpenOver();
  const shown = useShownTitle();
  const mayEdit = useUser().may('scores.edit');
  const scores = useApi<{ scores: Score[] }>('/scores');
  const isEmpty = scores.data?.scores.length === 0;
  const make = mayEdit && (
    <Button icon={PlusIcon} onClick={() => openOver('/contacts/scores/new')}>
      {text.newScore}
    </Button>
  );
  const names = new Intl.ListFormat(locale, { type: 'unit' });
  const levelsOf = ({ levels }: Score) => names.format(levels.map(({ title }) => shown(title)));
  return (
    <Page title={own.scores} actions={!isEmpty && make}>
      <Content {...scores}>
        {({ scores: rows }) => {
          if (!rows.length) {
            return (
              <Empty dot icon={ChartLineUpIcon} title={text.none} action={make}>
                {text.noneText}
              </Empty>
            );
          }
          if (phone) {
            return (
              <List>
                {rows.map((score) => (
                  <ListItem
                    key={score.id}
                    to={`/contacts/scores/${score.id}`}
                    title={shown(score.title)}
                    detail={levelsOf(score)}
                  />
                ))}
              </List>
            );
          }
          return (
            <Table
              roomy
              label={own.scores}
              rows={rows}
              rowId={({ id }) => id}
              rowLabel={({ title }) => shown(title)}
              columns={[
                {
                  ...{ id: 'title', title: text.title, width: '40%' },
                  cell: ({ id, title, description }) => (
                    <>
                      <TextLink
                        alone
                        to={`/contacts/scores/${id}`}
                        className="text-[15px] text-text"
                      >
                        <bdi>{shown(title)}</bdi>
                      </TextLink>
                      {description && (
                        <bdi className="block text-small wrap-anywhere text-text-muted">
                          {description}
                        </bdi>
                      )}
                    </>
                  ),
                },
                { ...{ id: 'levels', title: text.levels, width: '30%' }, cell: levelsOf },
                {
                  ...{ id: 'name', title: text.apiName, width: '23%' },
                  cell: ({ name }) => (
                    <bdi dir="ltr" className="font-mono text-small wrap-anywhere">
                      {name}
                    </bdi>
                  ),
                },
                {
                  ...{ id: 'more', title: own.actions, hideTitle: true, width: '7%' },
                  cell: (score) => <ScoreMenu score={score} onDeleted={scores.reload} />,
                },
              ]}
            />
          );
        }}
      </Content>
    </Page>
  );
}
