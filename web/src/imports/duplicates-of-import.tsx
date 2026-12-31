import { api } from '@vocator/plugin-kit/screen';
import { Button, Content, Section, Stack, Table, TextLink, useWords } from '@vocator/ui-kit';

import type { PairedContact, PairState } from '../../../server/src/imports.ts';
import { useNameOf } from '../contacts/use-contacts.ts';
import { useReasons, type PossiblePair } from '../duplicates/use-duplicates.ts';
import { duplicateWords } from '../duplicates/words.ts';
import type { ContactField } from '../fields/use-fields.ts';
import { sure } from '../sure.ts';
import type { OneImport } from './use-imports.ts';
import { useRows } from './use-rows.ts';
import { importWords } from './words.ts';

interface Pair extends Pick<PossiblePair, 'reasons'> {
  number: number;
  state: PairState;
  mayMerge: boolean;
  /** Nothing for one that is deleted. */
  contacts: [PairedContact | null, PairedContact | null];
}

/** The possible duplicates that an import caused, with what happened with them since. */
export function DuplicatesOfImport({ one, fields }: { one: OneImport; fields: ContactField[] }) {
  const text = useWords(importWords);
  const own = useWords(duplicateWords);
  const nameOf = useNameOf();
  const explain = useReasons(fields);
  const path = `/imports/${one.id}/duplicates`;
  const { rows, more, state, offline, showMore } = useRows<Pair>(async (before) => {
    const { pairs, more } = await api<{ pairs: Pair[]; more: boolean }>(
      `${path}?skip=${before.length}`,
    );
    return { rows: pairs, more };
  }, path);

  function action({ number, state, mayMerge, contacts: [one, other] }: Pair) {
    if (!one || !other || state !== 'open') {
      return text.pairStates[state];
    }
    const names = [one, other].map((contact) => `\u2068${nameOf(contact)}\u2069`);
    const label = [String(number), sure(names[0]), sure(names[1])] as const;
    return mayMerge ? (
      <Button
        kind="second"
        size="small"
        aria-label={text.mergePair(...label)}
        to={`/contacts/merge/${one.id}/${other.id}`}
      >
        {own.merge}
      </Button>
    ) : (
      <Button
        kind="second"
        size="small"
        aria-label={text.comparePair(...label)}
        to={`/contacts/duplicates?contact=${one.id}`}
      >
        {own.compare}
      </Button>
    );
  }

  const isHidden = state === 'ready' && !more && sure(rows).length < sure(one.result).duplicates;
  return (
    <Section title={text.duplicates}>
      <Stack>
        <p className="text-text-muted">
          {text.pairsText} {isHidden && text.pairsHidden}
        </p>
        <Content state={rows ? 'ready' : state} offline={offline} data={rows} onRetry={showMore}>
          {(rows) =>
            rows.length > 0 && (
              <Table
                label={text.duplicates}
                rows={rows}
                rowId={({ number, contacts }) =>
                  [number, ...contacts.map((contact) => contact?.id)].join()
                }
                columns={[
                  { id: 'number', title: text.row, width: '12%', cell: ({ number }) => number },
                  {
                    ...{ id: 'contacts', title: text.contacts, width: '34%' },
                    cell: ({ state, contacts }) => (
                      // Merged ones are one contact now.
                      <ul className="flex min-w-52 flex-col gap-2 py-1">
                        {contacts.slice(0, state === 'merged' ? 1 : 2).map((contact, index) => (
                          // eslint-disable-next-line react/no-array-index-key -- The same one can be there twice, and it has no state.
                          <li key={index} className="wrap-anywhere">
                            {contact ? (
                              <>
                                <TextLink alone to={`/contacts/${contact.id}`}>
                                  <bdi>{nameOf(contact)}</bdi>
                                </TextLink>
                                {/* Two people who look the same mostly have the same name. */}
                                {contact.email && contact.email !== nameOf(contact) && (
                                  <span className="block text-small text-text-muted">
                                    <bdi dir="ltr">{contact.email}</bdi>
                                  </span>
                                )}
                              </>
                            ) : (
                              <span className="text-text-muted">{text.deletedContact}</span>
                            )}
                          </li>
                        ))}
                      </ul>
                    ),
                  },
                  {
                    ...{ id: 'same', title: text.whatIsSame },
                    cell: ({ reasons }) => (
                      <span className="wrap-anywhere">{explain(reasons).join('. ')}</span>
                    ),
                  },
                  { id: 'action', title: own.merge, width: '20%', cell: action },
                ]}
              />
            )
          }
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
