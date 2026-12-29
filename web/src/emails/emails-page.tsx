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
  Status,
  Table,
  TextLink,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import type { EmailKind } from '../../../server/src/unsubscribing.ts';
import { usePhone } from '../use-phone.ts';
import { useWhen } from '../when.ts';
import { words } from '../words.ts';
import { EmailMenu } from './email-menu.tsx';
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
      actions={mayEdit && emails.state !== 'empty' && make}
    >
      <Content
        {...emails}
        empty={
          <Empty icon={EnvelopeSimpleIcon} title={text.noEmails} action={mayEdit && make}>
            {text.noEmailsText}
          </Empty>
        }
      >
        {(emails_) =>
          phone ? (
            <List>
              {emails_.map((email) => (
                <ListItem
                  key={email.id}
                  to={`/emails/${email.id}`}
                  title={email.name}
                  detail={
                    <>
                      <State {...email} />
                      <span className="block">{lastChange(email)}</span>
                    </>
                  }
                />
              ))}
            </List>
          ) : (
            <Table
              label={own.emails}
              rows={emails_}
              rowId={({ id }) => id}
              columns={[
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
                  cell: (email) => <span className="text-text-muted">{lastChange(email)}</span>,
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
              ]}
            />
          )
        }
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
