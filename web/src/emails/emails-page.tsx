import { EnvelopeSimpleIcon, PlusIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  Empty,
  List,
  ListItem,
  Page,
  SearchField,
  Status,
  Table,
  TextLink,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import type { EmailKind } from '../../../server/src/unsubscribing.ts';
import { BinMenu } from '../bin/bin-menu.tsx';
import { withCategories } from '../categories/column.tsx';
import { useCategoryFilter } from '../categories/tools.tsx';
import { useListAddress } from '../list-address.ts';
import { usePhone } from '../use-phone.ts';
import { useWhen } from '../when.ts';
import { words } from '../words.ts';
import { EmailMenu } from './email-menu.tsx';
import { matches } from './find.ts';
import { NewEmail } from './new-email.tsx';
import { emailWords } from './words.ts';

interface Row {
  id: string;
  name: string;
  kind: EmailKind;
  changedAt: string;
  /** Empty when that person is deleted. */
  changedBy: string | null;
  /** The number of the newest version. */
  version: number | null;
  /** Whether the draft is different from it. */
  changed: boolean;
}

export function EmailsPage() {
  const text = useWords(emailWords);
  const own = useWords(words);
  const phone = usePhone();
  const when = useWhen();
  const me = useUser();
  const emails = useApi<Row[]>('/emails');
  const { words: wanted, typed, type } = useListAddress();
  const categories = useCategoryFilter('emails');
  const { number } = useLanguage();
  const [making, setMaking] = useState(false);
  const mayEdit = me.may('emails.edit');
  const make = (
    <Button icon={PlusIcon} onClick={() => setMaking(true)}>
      {text.newEmail}
    </Button>
  );
  const lastChange = ({ changedAt, changedBy }: Row) =>
    text.by(when.moment(changedAt, phone), `\u2068${changedBy ?? text.someone}\u2069`);
  return (
    <Page
      title={own.emails}
      intro={phone ? undefined : text.intro}
      actions={
        <>
          {me.may('emails.delete') && <BinMenu kind="email" />}
          {mayEdit && emails.state !== 'empty' && make}
        </>
      }
    >
      <Content
        {...emails}
        {...(categories.loading && { state: 'loading' })}
        empty={
          <Empty icon={EnvelopeSimpleIcon} title={text.noEmails} action={mayEdit && make}>
            {text.noEmailsText}
          </Empty>
        }
      >
        {(all) => {
          const rows = all.filter(
            ({ id, name }) => categories.matches(id) && matches(wanted, name),
          );
          return (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <SearchField
                  label={text.searchEmails}
                  maxLength={200}
                  className="max-sm:w-full"
                  value={typed}
                  onChange={({ target }) => type(target.value)}
                />
                {categories.field}
                <p role="status" className="text-small text-text-muted">
                  {text.found(rows.length, number(rows.length))}
                </p>
              </div>
              {!rows.length ? (
                <Empty icon={EnvelopeSimpleIcon} title={text.notFound}>
                  {text.notFoundText}
                </Empty>
              ) : phone ? (
                <List>
                  {rows.map((email) => (
                    <ListItem
                      key={email.id}
                      to={`/emails/${email.id}`}
                      title={email.name}
                      detail={
                        <>
                          <State {...email} />
                          <span className="block">{lastChange(email)}</span>
                          {categories.tags(email.id)}
                        </>
                      }
                    />
                  ))}
                </List>
              ) : (
                <Table
                  label={own.emails}
                  rows={rows}
                  rowId={({ id }) => id}
                  columns={withCategories<Row>(
                    [
                      {
                        id: 'name',
                        title: text.name,
                        width: '42%',
                        cell: ({ id, name }) => (
                          <TextLink alone to={`/emails/${id}`} className="text-[15px] text-text">
                            <bdi>{name}</bdi>
                          </TextLink>
                        ),
                      },
                      {
                        id: 'state',
                        title: text.state,
                        width: '24%',
                        cell: (email) => <State {...email} />,
                      },
                      {
                        id: 'changed',
                        title: text.lastChanged,
                        width: '27%',
                        cell: (email) => (
                          <span className="text-text-muted">{lastChange(email)}</span>
                        ),
                      },
                      {
                        id: 'more',
                        title: own.actions,
                        hideTitle: true,
                        width: '7%',
                        cell: ({ id, name, kind }) => (
                          <EmailMenu {...{ id, name, kind }} onDeleted={emails.reload} />
                        ),
                      },
                    ],
                    categories,
                    own.categories,
                    'changed',
                  )}
                />
              )}
            </div>
          );
        }}
      </Content>
      {making && <NewEmail onClose={() => setMaking(false)} />}
    </Page>
  );
}

/** Whether an email is published, and whether the draft went on since. */
export function State({ version, changed }: Pick<Row, 'version' | 'changed'>) {
  const text = useWords(emailWords);
  const { number } = useLanguage();
  if (!version) {
    return <Status tone="draft">{text.notPublished}</Status>;
  }
  const shown = number(version);
  return changed ? (
    <Status tone="draft">{text.changedSince(shown)}</Status>
  ) : (
    <Status tone="good">{text.isPublished(shown)}</Status>
  );
}
