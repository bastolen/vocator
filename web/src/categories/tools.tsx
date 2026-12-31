import { useMemo, useState, type ReactNode } from 'react';

import {
  api,
  CategoryToolsContext,
  useApi,
  useUser,
  type CategoryFieldProps,
  type CategoryFilter,
} from '@vocator/plugin-kit/screen';
import { ChoicesField, Tag, TagField, toast, useLanguage, useWords } from '@vocator/ui-kit';

import { isolate } from '../activity-sentence.ts';
import { readNames, useListAddress } from '../list-address.ts';
import { useExplain } from '../use-task.ts';
import { categoryWords } from './words.ts';

interface OfKind {
  categories: { id: string; name: string }[];
  /** The ids of the categories of each item that has any. */
  items: Record<string, string[]>;
  mayEdit: boolean;
  /** Whether a new name becomes a category. */
  mayMake: boolean;
}

/** What is in the address for items without a category. No id looks like this. */
const without = 'none';

/** The categories of one kind of item. Who may not see categories gets nothing. */
function useOfKind(kind: string) {
  const mayView = useUser().may('categories.view');
  const { data, error, reload } = useApi<OfKind>(
    mayView ? `/categories/kinds/${encodeURIComponent(kind)}` : undefined,
  );
  return { data, reload, loading: mayView && !data && !error };
}

const namesOf = ({ categories, items }: OfKind, id: string) => {
  const own = new Set(items[id]);
  return categories.filter((category) => own.has(category.id)).map(({ name }) => name);
};

function Names({ names }: { names: string[] }) {
  return (
    <span className="flex flex-wrap gap-1.5 text-text max-sm:mt-1">
      {names.map((name) => (
        <Tag key={name} wrap>
          {name}
        </Tag>
      ))}
    </span>
  );
}

/** The categories of one item. A change is saved at once, and is no change of the item itself. */
export function CategoryField({ kind, id, hideLabel }: CategoryFieldProps) {
  const text = useWords(categoryWords);
  const explain = useExplain();
  const { data, reload } = useOfKind(kind);
  // What someone just changed shows at once, and not only after the server has it.
  const [now, setNow] = useState<{ from: OfKind; names: string[] }>();
  const [problem, setProblem] = useState<string>();
  if (!data) {
    return null;
  }
  const names = now?.from === data ? now.names : namesOf(data, id);
  if (!data.mayEdit) {
    return names.length ? (
      <Names names={names} />
    ) : (
      <span className="text-text-muted">{text.noneChosen}</span>
    );
  }
  const known = data.categories.map(({ name }) => name);
  async function save(from: OfKind, next: string[]) {
    const add = next.filter((name) => !names.includes(name));
    const remove = names.filter((name) => !next.includes(name));
    const unknown = add.find((name) => !known.includes(name));
    if (unknown && !from.mayMake) {
      return setProblem(text.cannotMake(isolate(unknown)));
    }
    setProblem(undefined);
    setNow({ from, names: next });
    try {
      await api(`/categories/kinds/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`, {
        json: { add, remove },
      });
      toast({ title: text.changed });
    } catch (error) {
      setNow(undefined);
      setProblem(explain(error));
    }
    reload();
  }
  return (
    <TagField
      hideLabel={hideLabel}
      label={text.categories}
      hint={data.mayMake ? text.fieldHint : text.chooseHint}
      error={problem}
      values={names}
      suggestions={known}
      onChange={(next) => void save(data, next)}
    />
  );
}

/** The filter of a list. What someone chooses is in the address: `?category=id,id`. */
export function useCategoryFilter(kind: string): CategoryFilter {
  const text = useWords(categoryWords);
  const { number } = useLanguage();
  const { data, reload, loading } = useOfKind(kind);
  const { values, change } = useListAddress();
  const given = values.get('category') ?? '';
  return useMemo(() => {
    const { categories = [], items = {} } = data ?? {};
    const all = Object.values(items).flat();
    const options = [
      ...categories.map(({ id, name }) => {
        const count = all.filter((other) => other === id).length;
        return { value: id, label: name, detail: text.items(count, number(count)) };
      }),
      { value: without, label: text.without },
    ];
    // Someone can have deleted a category since this address was made.
    const chosen = (readNames(new URLSearchParams({ given }), 'given') ?? []).filter((id) =>
      options.some(({ value }) => value === id),
    );
    const shown = categories.length > 0;
    const field = shown && (
      <div className="w-64 max-w-full max-sm:w-full">
        <ChoicesField
          hideLabel
          label={text.filter}
          placeholder={text.all}
          options={options}
          values={chosen}
          onChange={(next) => change({ category: next.join() || undefined, page: undefined })}
        />
      </div>
    );
    return {
      ...{ field, shown, loading, reload },
      matches: (id) =>
        !shown ||
        !chosen.length ||
        chosen.some((category) =>
          category === without ? !items[id]?.length : items[id]?.includes(category),
        ),
      tags(id) {
        const names = data ? namesOf(data, id) : [];
        return names.length ? <Names names={names} /> : null;
      },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `change` always reads the newest address.
  }, [data, loading, given, text, number, reload]);
}

const tools = { Field: CategoryField, useFilter: useCategoryFilter };

/** Gives Vocator and its plugins the same field and filter. */
export function CategoryToolsProvider({ children }: { children: ReactNode }) {
  return <CategoryToolsContext value={tools}>{children}</CategoryToolsContext>;
}
