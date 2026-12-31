import { useApi } from '@vocator/plugin-kit/screen';
import { useLanguage, useWords } from '@vocator/ui-kit';

import { campaignWords } from './words.ts';

/** Before someone deletes something: which campaigns need it. It is only there when there are some. */
export function CampaignUses({
  type,
  id,
}: {
  type: 'email' | 'form' | 'field' | 'segment' | 'campaign' | 'score';
  id: string;
}) {
  const text = useWords(campaignWords);
  const { number, locale } = useLanguage();
  const { data } = useApi<{ count: number; names: string[] }>(
    `/campaigns/uses?type=${type}&id=${encodeURIComponent(id)}`,
  );
  if (!data?.count) {
    return null;
  }
  const { count, names } = data;
  const isolated = names.map((name) => `\u2068${name}\u2069`);
  const list = new Intl.ListFormat(locale, { type: 'unit' }).format(isolated);
  return (
    <span role="status" className="mt-3 block font-semibold">
      {!names.length
        ? text.usedCount(count, number(count))
        : count > names.length
          ? text.usedMore(list, number(count - names.length))
          : text.usedIn(list)}{' '}
      {text.usedText}
    </span>
  );
}
