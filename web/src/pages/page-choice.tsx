import { useApi, useUser } from '@vocator/plugin-kit/screen';
import { ChoiceField, useWords } from '@vocator/ui-kit';

import type { PageRow } from './pages-page.tsx';
import { pageWords } from './words.ts';

interface Props {
  /** The address in the link now. */
  link: string;
  onChoose: (link: string) => void;
}

/** Picks a landing page for a link, so nobody has to copy its address. */
export function PageChoice(props: Props) {
  return useUser().may('pages.view') && <Choice {...props} />;
}

function Choice({ link, onChoose }: Props) {
  const text = useWords(pageWords);
  const { data } = useApi<{ pages: PageRow[]; publicUrl: string }>('/pages');
  if (!data?.pages.length) {
    return null;
  }
  const site = data.publicUrl.replace(/\/+$/, '');
  // A link keeps working after another address, because the old one goes on to the new one.
  const options = data.pages.map(({ name, address, isHome, published }) => ({
    value: `${site}/${isHome ? '' : address}`,
    label: name,
    detail: [`\u2066/${isHome ? '' : address}\u2069`, !published && text.notLive]
      .filter(Boolean)
      .join(', '),
  }));
  return (
    <ChoiceField
      label={text.pickPage}
      placeholder={text.pickPageNone}
      options={options}
      value={options.some(({ value }) => value === link) ? link : ''}
      onChange={onChoose}
    />
  );
}
