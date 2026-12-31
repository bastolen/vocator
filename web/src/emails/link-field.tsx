import { useState } from 'react';

import { useMergeFields } from '@vocator/plugin-kit/screen';
import { MergeTextField } from '@vocator/ui-kit';

import { PdfChoice } from '../library/pdf-choice.tsx';
import { PageChoice } from '../pages/page-choice.tsx';
import { complete, linkOf, partsOfLink } from './link-parts.ts';

/** The address of a link, which can have merge tags after the domain. */
export function LinkField({
  value = '',
  onChange,
  noPages,
  ...props
}: {
  label: string;
  hint?: string;
  error?: string;
  value?: string;
  onChange: (link: string) => void;
  onEnter?: () => void;
  /** For a link that never goes to a landing page or a PDF, such as the one of a video. */
  noPages?: boolean;
}) {
  const fields = useMergeFields();
  /** The same parts as long as nobody else changes the address, so the cursor stays. */
  const [last, setLast] = useState(() => ({ link: value, parts: partsOfLink(value) }));
  if (last.link !== value) {
    setLast({ link: value, parts: partsOfLink(value) });
  }
  const field = (
    <MergeTextField
      {...props}
      compact
      fields={fields}
      value={last.parts}
      onChange={(parts) => {
        const link = linkOf(parts).slice(0, 2000);
        setLast({ link, parts });
        onChange(link);
      }}
      onBlur={() => {
        const link = complete(value);
        if (link !== value) {
          onChange(link);
        }
      }}
    />
  );
  if (noPages) {
    return field;
  }
  return (
    <>
      {field}
      <PageChoice link={value} onChoose={onChange} />
      <PdfChoice link={value} onChoose={onChange} />
    </>
  );
}
