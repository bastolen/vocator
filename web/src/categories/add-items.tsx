import { useState } from 'react';

import { api, useApi } from '@vocator/plugin-kit/screen';
import {
  Button,
  Checkbox,
  Content,
  Dialog,
  Empty,
  Glyph,
  SearchField,
  SelectField,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { isolate } from '../activity-sentence.ts';
import { matches } from '../emails/find.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { useKind, type Group } from './kinds.ts';
import { categoryWords } from './words.ts';

/** Of one kind at once. More of them would make a list that nobody reads. */
const most = 25;

const keyOf = (kind: string, id: string) => `${kind} ${id}`;

/** Searches in everything that can be in a category, to put several items in it at once. */
export function AddItems({
  category: { id, name },
  onClose,
  onDone,
}: {
  category: { id: string; name: string };
  onClose: () => void;
  onDone: () => void;
}) {
  const text = useWords(categoryWords);
  const own = useWords(words);
  const { number } = useLanguage();
  const kindOf = useKind();
  const choices = useApi<Group[]>(`/categories/${id}/choices`);
  const [typed, setTyped] = useState('');
  const [only, setOnly] = useState('all');
  const [chosen, setChosen] = useState<Map<string, { kind: string; id: string }>>(new Map());
  const [tried, setTried] = useState(false);
  const { busy, run, problem } = useTask();
  const count = chosen.size;

  function choose(kind: string, item: string, on: boolean) {
    const next = new Map(chosen);
    if (on) {
      next.set(keyOf(kind, item), { kind, id: item });
    } else {
      next.delete(keyOf(kind, item));
    }
    setChosen(next);
  }
  function add() {
    if (!count) {
      return setTried(true);
    }
    void run(async () => {
      const json = { items: [...chosen.values()] };
      const { added } = await api<{ added: number }>(`/categories/${id}/items`, { json });
      toast({ title: text.added(added, number(added)) });
      onDone();
    });
  }
  const wrong = problem ?? (tried && !count ? text.chooseFirst : undefined);
  const isEmpty = choices.state === 'empty';
  return (
    <Dialog
      large
      open
      onClose={onClose}
      onSubmit={add}
      title={text.addItems}
      intro={text.addIntro(isolate(name))}
      actions={
        <>
          {wrong && (
            <p role="alert" className="me-auto text-small text-danger">
              {wrong}
            </p>
          )}
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          {!isEmpty && <Button busy={busy}>{text.add(count, number(count))}</Button>}
        </>
      }
    >
      <Content {...choices} empty={<Empty title={text.noChoices} />}>
        {(groups) => {
          const found = groups
            .filter(({ kind }) => only === 'all' || kind === only)
            .map((group) => ({
              ...group,
              items: group.items.filter(({ name }) => matches(typed, name)),
            }))
            .filter(({ items }) => items.length);
          return (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap gap-3">
                <SearchField
                  autoFocus
                  label={text.findItems}
                  maxLength={200}
                  className="grow"
                  value={typed}
                  onChange={({ target }) => setTyped(target.value)}
                  // It searches while someone types, so Enter should not send the form.
                  onKeyDown={(event) => event.key === 'Enter' && event.preventDefault()}
                />
                <div className="w-48 max-sm:w-full">
                  <SelectField
                    hideLabel
                    label={text.kind}
                    options={[
                      { value: 'all', label: text.everything },
                      ...groups.map((group) => ({
                        value: group.kind,
                        label: kindOf(group).title,
                      })),
                    ]}
                    value={only}
                    onChange={setOnly}
                  />
                </div>
              </div>
              <p role="status" className="sr-only">
                {text.items(
                  found.reduce((sum, { items }) => sum + items.length, 0),
                  number(found.reduce((sum, { items }) => sum + items.length, 0)),
                )}
              </p>
              <div className="flex h-[min(45vh,420px)] flex-col gap-5 overflow-y-auto">
                {!found.length && <p className="py-2 text-text-muted">{text.noItems}</p>}
                {found.map((group) => {
                  const { title, icon } = kindOf(group);
                  const left = group.items.length - most;
                  return (
                    <fieldset key={group.kind} className="min-w-0">
                      <legend className="mb-1 flex items-center gap-2 font-semibold">
                        {icon && <Glyph icon={icon} size={17} className="text-text-muted" />}
                        {title}
                      </legend>
                      <div className="flex flex-col items-start">
                        {group.items.slice(0, most).map(({ id, name }) => (
                          <Checkbox
                            key={id}
                            label={name}
                            checked={chosen.has(keyOf(group.kind, id))}
                            onChange={({ target }) => choose(group.kind, id, target.checked)}
                          />
                        ))}
                      </div>
                      {left > 0 && (
                        <p className="py-1 text-small text-text-muted">{text.more(number(left))}</p>
                      )}
                    </fieldset>
                  );
                })}
              </div>
            </div>
          );
        }}
      </Content>
    </Dialog>
  );
}
