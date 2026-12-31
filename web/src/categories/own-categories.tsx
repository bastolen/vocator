import { useUser, type CategoryFieldProps } from '@vocator/plugin-kit/screen';
import { Section, useWords } from '@vocator/ui-kit';

import { words } from '../words.ts';
import { CategoryField } from './tools.tsx';

/** The categories of an item in a part of its page, for who may see categories. */
export function OwnCategories(item: Pick<CategoryFieldProps, 'kind' | 'id'>) {
  const text = useWords(words);
  return (
    useUser().may('categories.view') && (
      <Section title={text.categories}>
        <CategoryField hideLabel {...item} />
      </Section>
    )
  );
}
