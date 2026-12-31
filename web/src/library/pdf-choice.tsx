import { useApi, useUser } from '@vocator/plugin-kit/screen';
import { ChoiceField, useWords } from '@vocator/ui-kit';

import { maySeeLibrary } from './may.ts';
import { libraryWords } from './words.ts';

interface Props {
  /** The address in the link now. */
  link: string;
  onChoose: (link: string) => void;
}

/** Picks a PDF for a link, so nobody has to copy its address. */
export function PdfChoice(props: Props) {
  return maySeeLibrary(useUser()) && <Choice {...props} />;
}

function Choice({ link, onChoose }: Props) {
  const text = useWords(libraryWords);
  const { data } = useApi<{ name: string; path: string; link: string }[]>('/files/pdfs');
  if (!data?.length) {
    return null;
  }
  const options = data.map(({ name, path, link }) => ({
    ...{ value: link, label: name },
    detail: `\u2066${path}\u2069`,
  }));
  return (
    <ChoiceField
      label={text.pickPdf}
      placeholder={text.pickPdfNone}
      options={options}
      value={options.some(({ value }) => value === link) ? link : ''}
      onChange={onChoose}
    />
  );
}
