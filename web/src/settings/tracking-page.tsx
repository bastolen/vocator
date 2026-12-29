import { GlobeIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { useApi } from '@vocator/plugin-kit/screen';
import {
  Bars,
  Code,
  Content,
  IconTile,
  List,
  ListItem,
  Notice,
  Section,
  Segmented,
  Stack,
  Status,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import type { TrackingData, WebsiteViews } from '../../../server/src/tracking-routes.ts';
import { pageWords } from '../pages/words.ts';
import { useWhen } from '../when.ts';
import { SettingsPage } from './settings-pages.tsx';
import { codeFor } from './tracking-code.ts';
import { SignedIn } from './tracking-key.tsx';
import { LandingPages } from './tracking-landing.tsx';
import { TrackingSettings } from './tracking-settings.tsx';
import { trackingWords } from './tracking-words.ts';

const periods = ['7', '30', '90'] as const;

export function TrackingPage() {
  const text = useWords(trackingWords);
  const tracking = useApi<TrackingData>('/tracking');
  return (
    <SettingsPage of="websites" intro={text.intro}>
      <Content {...tracking} kind="form">
        {(data) => (
          <Stack gap="large">
            <Section title={text.settings}>
              <TrackingSettings data={data} reload={tracking.reload} />
            </Section>
            <LandingPages pages={data.pages} reload={tracking.reload} />
            <div className="grid gap-x-16 gap-y-10 lg:grid-cols-2">
              <Section title={text.code} intro={text.codeIntro}>
                {data.on.value === 'off' && <Notice>{text.codeOff}</Notice>}
                <Code stacked label={text.copyCode}>
                  {codeFor(data.script)}
                </Code>
                <p className="text-small text-text-muted">{text.sameDomain}</p>
              </Section>
              <Stack gap="large">
                <Seen seen={data.seen} />
                <SignedIn data={data} reload={tracking.reload} />
              </Stack>
            </div>
            <Views />
          </Stack>
        )}
      </Content>
    </SettingsPage>
  );
}

function Seen({ seen }: { seen: TrackingData['seen'] }) {
  const text = useWords(trackingWords);
  const { moment } = useWhen();
  return (
    <Section title={text.seen}>
      {seen.length ? (
        <List>
          {seen.map(({ website, lastViewAt, working }) => (
            <ListItem
              key={website}
              before={<IconTile icon={GlobeIcon} />}
              title={website}
              after={
                <span className="flex flex-wrap items-center justify-end gap-x-3">
                  {moment(lastViewAt, true)}
                  {working && <Status tone="good">{text.working}</Status>}
                </span>
              }
            />
          ))}
        </List>
      ) : (
        <p className="text-text-muted">{text.seenNone}</p>
      )}
    </Section>
  );
}

/** How often visitors opened the pages of all websites together, and which ones the most. */
function Views() {
  const text = useWords(trackingWords);
  const common = useWords(pageWords);
  const { number, date } = useLanguage();
  const [period, setPeriod] = useState<(typeof periods)[number]>('30');
  const views = useApi<WebsiteViews>(`/tracking/views?days=${period}`);
  // At noon, so no time zone makes it the day before.
  const dayOf = (name: string) =>
    date(new Date(`${name}T12:00:00`), { day: 'numeric', month: 'long' });
  return (
    <Section
      title={text.views}
      intro={text.viewsIntro}
      actions={
        <Segmented
          label={common.period}
          value={period}
          onChange={setPeriod}
          options={periods.map((days) => ({ value: days, label: common.lastDays(number(+days)) }))}
        />
      }
    >
      <Content {...views}>
        {({ days, pages }) => {
          const total = number(days.reduce((sum, { views }) => sum + views, 0));
          if (!pages.length) {
            return <p className="text-text-muted">{text.noViews}</p>;
          }
          return (
            <Stack gap="large">
              <Bars
                label={common.viewsChart(total, number(days.length))}
                bars={days.map((one) => ({ label: dayOf(one.day), value: one.views }))}
              />
              <section aria-labelledby="most-viewed">
                <h3 id="most-viewed" className="font-semibold">
                  {text.pages}
                </h3>
                <List>
                  {pages.map(({ id, website, address, title, views }) => (
                    <ListItem
                      key={id}
                      title={<span className="wrap-anywhere">{title || website + address}</span>}
                      detail={title && <span className="wrap-anywhere">{website + address}</span>}
                      after={text.count(views, number(views))}
                    />
                  ))}
                </List>
              </section>
            </Stack>
          );
        }}
      </Content>
    </Section>
  );
}
