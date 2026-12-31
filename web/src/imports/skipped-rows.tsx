import { api } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  Section,
  Stack,
  Table,
  TextLink,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import type { ContactField } from '../fields/use-fields.ts';
import { useReason, type OneImport } from './use-imports.ts';
import { useRows } from './use-rows.ts';
import { importWords } from './words.ts';

interface SkippedRow {
  number: number;
  /** Nothing when this person may not see who it is. */
  who: string | null;
  problem: string;
  field: string | null;
  value: string | null;
  /** The contact that it is about, when this person may see it. */
  contactId: string | null;
}

/** The rows that were not imported, with the reason. */
export function SkippedRows({ one, fields }: { one: OneImport; fields: ContactField[] }) {
  const text = useWords(importWords);
  const { number } = useLanguage();
  const reasonOf = useReason(fields);
  const path = `/imports/${one.id}/skipped`;
  const { rows, more, state, offline, showMore } = useRows<SkippedRow>(
    (before) => api(`${path}?after=${before.at(-1)?.number ?? 0}`),
    path,
  );

  // They are gone after a while.
  if (state === 'ready' && !rows?.length) {
    return null;
  }
  return (
    <Section title={text.skippedRows}>
      <Stack>
        <p className="text-text-muted">{text.skippedText(number(one.daysToSee))}</p>
        <Content state={rows ? 'ready' : state} offline={offline} data={rows} onRetry={showMore}>
          {(rows) => (
            <Table
              label={text.skippedRows}
              rows={rows}
              rowId={({ number }) => String(number)}
              columns={[
                { id: 'number', title: text.row, width: '15%', cell: ({ number }) => number },
                ...(rows.some(({ who }) => who !== null)
                  ? [
                      {
                        ...{ id: 'who', title: text.person, width: '35%' },
                        cell: ({ who, contactId }: SkippedRow) => (
                          <bdi className="wrap-anywhere">
                            {contactId ? (
                              <TextLink alone to={`/contacts/${contactId}`}>
                                {who || text.seeContact}
                              </TextLink>
                            ) : (
                              who
                            )}
                          </bdi>
                        ),
                      },
                    ]
                  : []),
                {
                  ...{ id: 'why', title: text.reason },
                  cell: (row) => (
                    <span className="wrap-anywhere">
                      {reasonOf(row)}
                      {row.value && (
                        <span className="block text-small text-text-muted">
                          <bdi>{row.value}</bdi>
                        </span>
                      )}
                    </span>
                  ),
                },
              ]}
            />
          )}
        </Content>
        {more && (
          <Button
            kind="second"
            className="self-start"
            busy={state === 'loading'}
            onClick={showMore}
          >
            {text.showMore}
          </Button>
        )}
      </Stack>
    </Section>
  );
}
