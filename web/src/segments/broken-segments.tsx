import { Notice, useLanguage, useWords } from '@vocator/ui-kit';

import { segmentWords } from './words.ts';

/** Warns about the chosen segments with a rule about something that is gone. */
export function BrokenSegments({
  segments,
  chosen,
}: {
  segments: { id: string; name: string; broken: boolean }[];
  chosen: (string | null | undefined)[];
}) {
  const text = useWords(segmentWords);
  const { locale } = useLanguage();
  const broken = segments.filter(({ id, broken }) => broken && chosen.includes(id));
  if (!broken.length) {
    return null;
  }
  const names = broken.map(({ name }) => `\u2068${name}\u2069`);
  return (
    <Notice tone="wait" title={text.brokenTitle(new Intl.ListFormat(locale).format(names))}>
      {text.broken}
    </Notice>
  );
}
