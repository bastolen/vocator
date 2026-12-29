import { useEffect } from 'react';

import { useApi } from '@vocator/plugin-kit/screen';
import { ChoiceField, useWords } from '@vocator/ui-kit';

import type { SegmentRow } from '../segments/use-segments.ts';
import { useNewest } from '../use-newest.ts';
import { importWords } from './words.ts';

const newSegment = 'new';

/** The segment that everyone in the import joins. */
export function SegmentChoice({
  value,
  onChange,
  onNew,
}: {
  value: string | null;
  onChange: (id: string | null) => void;
  /** Someone wants a new one. The form for it cannot be inside another form. */
  onNew: () => void;
}) {
  const text = useWords(importWords);
  const { data = [], reload } = useApi<SegmentRow[]>('/segments');
  const now = useNewest({ data, reload });
  useEffect(() => {
    // Someone just made it.
    if (value && !now.current.data.some(({ id }) => id === value)) {
      now.current.reload();
    }
  }, [value, now]);
  return (
    <ChoiceField
      label={text.segment}
      hint={text.segmentHint}
      value={value ?? ''}
      options={[
        { value: '', label: text.noSegment },
        { value: newSegment, label: text.newSegment },
        ...data.filter(({ closed }) => !closed).map(({ id, name }) => ({ value: id, label: name })),
      ]}
      onChange={(chosen) => (chosen === newSegment ? onNew() : onChange(chosen || null))}
    />
  );
}
