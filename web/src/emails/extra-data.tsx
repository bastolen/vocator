import { PlusIcon, TrashIcon } from '@phosphor-icons/react';
import { useRef, useState } from 'react';

import { Button, Field, IconButton, Section, useWords } from '@vocator/ui-kit';

import { mostExtraData, type ExtraData as Row } from '../../../server/src/email-content.ts';
import { sure } from '../sure.ts';
import { emailWords } from './words.ts';

/** What an app can send along with the email. Each row gives a merge tag. */
export function ExtraData({ data, onChange }: { data: Row[]; onChange: (data: Row[]) => void }) {
  const text = useWords(emailWords);
  const list = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState(data);
  // A row without a good name is only here. Something else can change the others, such as putting
  // back a version.
  const [saved, setSaved] = useState(data);
  if (JSON.stringify(data) !== JSON.stringify(saved)) {
    setSaved(data);
    setRows(data);
  }

  function save(next: Row[]) {
    const good = next.filter((row, index) => row.name && !isTwice(next, index));
    setRows(next);
    setSaved(good);
    if (JSON.stringify(good) !== JSON.stringify(data)) {
      onChange(good);
    }
  }
  const change = (index: number, part: Partial<Row>) =>
    save(rows.map((row, at) => (at === index ? { ...row, ...part } : row)));
  const goTo = (what: string) =>
    requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(what)?.focus());

  return (
    <Section title={text.extraData} intro={text.extraDataIntro}>
      <div
        ref={list}
        className="divide-y divide-line overflow-clip rounded-card shadow-[0_0_0_1px_var(--color-line)]"
      >
        {rows.map(({ name, example }, index) => (
          <div
            // Rows have nothing of their own that stays the same while someone types.
            // eslint-disable-next-line react/no-array-index-key -- A row has nothing of its own that stays the same while someone types.
            key={index}
            role="group"
            aria-label={name || text.newExtraData}
            data-row={index}
            className="flex items-start gap-3 px-6 py-4 max-sm:px-4"
          >
            <div className="grid min-w-0 grow gap-4 sm:grid-cols-2">
              <Field
                label={text.extraDataName}
                error={isTwice(rows, index) ? text.extraDataTwice : undefined}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                dir="ltr"
                value={name}
                onChange={({ target }) => change(index, { name: toName(target.value) })}
              />
              <Field
                label={text.extraDataExample}
                autoComplete="off"
                maxLength={200}
                value={example}
                onChange={({ target }) => change(index, { example: target.value })}
              />
            </div>
            <IconButton
              icon={TrashIcon}
              label={text.deleteExtraData(name)}
              className="mt-6"
              onClick={() => {
                save(rows.toSpliced(index, 1));
                goTo(
                  rows.length > 1 ? `[data-row="${Math.max(0, index - 1)}"] input` : '[data-add]',
                );
              }}
            />
          </div>
        ))}
        {rows.length < mostExtraData && (
          <div className="px-6 py-2.5 max-sm:px-4">
            <Button
              data-add
              type="button"
              kind="quiet"
              size="small"
              icon={PlusIcon}
              className="-ms-2.5"
              onClick={() => {
                save([...rows, { name: '', example: '' }]);
                goTo(`[data-row="${rows.length}"] input`);
              }}
            >
              {text.addExtraData}
            </Button>
          </div>
        )}
      </div>
    </Section>
  );
}

/** Whether a row above has this name. */
const isTwice = (rows: Row[], index: number) =>
  rows.findIndex(({ name }) => name && name === sure(rows[index]).name) < index &&
  Boolean(sure(rows[index]).name);

/** Only what can be in a merge tag, while someone types. */
const toName = (typed: string) =>
  typed
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^[^a-z]+/, '')
    .slice(0, 60);
