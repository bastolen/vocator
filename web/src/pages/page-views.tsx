import { useState } from 'react';

import { useApi } from '@vocator/plugin-kit/screen';
import { Bars, Content, Section, Segmented, Stack, useLanguage, useWords } from '@vocator/ui-kit';

import type { PageViews as Views } from '../../../server/src/page-views.ts';
import { sure } from '../sure.ts';
import { pageWords } from './words.ts';

const periods = ['7', '30', '90'] as const;

/** How often visitors got the page, and how many of them agreed that Vocator follows them. */
export function PageViews({ id, published }: { id: string; published: boolean }) {
  const text = useWords(pageWords);
  const { number, date } = useLanguage();
  const [period, setPeriod] = useState<(typeof periods)[number]>('30');
  const views = useApi<Views>(`/pages/${id}/views?days=${period}`);
  // At noon, so no time zone makes it the day before.
  const dayOf = (day: string) =>
    date(new Date(`${day}T12:00:00`), { day: 'numeric', month: 'long' });
  if (!published && views.data?.total === 0) {
    return (
      <Section title={text.views}>
        <p className="text-text-muted">{text.noViewsYet}</p>
      </Section>
    );
  }
  return (
    <Section title={text.views}>
      <Stack>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-prose text-text-muted">{text.viewsText}</p>
          <Segmented
            label={text.period}
            value={period}
            onChange={setPeriod}
            options={periods.map((days) => ({ value: days, label: text.lastDays(number(+days)) }))}
          />
        </div>
        <Content {...views}>
          {({ days, total, agreed }) => {
            const shown = number(days.reduce((sum, { views }) => sum + views, 0));
            return (
              <Stack>
                <dl className="flex flex-wrap gap-x-12 gap-y-4">
                  {[
                    [text.viewsToday, number(sure(days.at(-1)).views)],
                    [text.viewsIn(number(days.length)), shown],
                    [text.viewsEver, number(total)],
                    [text.agreedIn(number(days.length)), number(agreed)],
                  ].map(([title, value]) => (
                    <div key={title} className="flex flex-col-reverse">
                      <dt className="text-small text-text-muted">{title}</dt>
                      <dd className="m-0 font-display text-[32px] leading-tight">{value}</dd>
                    </div>
                  ))}
                </dl>
                <Bars
                  label={text.viewsChart(shown, number(days.length))}
                  bars={days.map(({ day, views }) => ({ label: dayOf(day), value: views }))}
                />
              </Stack>
            );
          }}
        </Content>
      </Stack>
    </Section>
  );
}
