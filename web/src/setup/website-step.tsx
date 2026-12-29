import { useState } from 'react';

import { api, useApi } from '@vocator/plugin-kit/screen';
import {
  Button,
  Code,
  Content,
  Details,
  Notice,
  RowsField,
  Section,
  Switch,
  useWords,
} from '@vocator/ui-kit';

import { mostWebsites, readWebsite } from '../../../server/src/form-place.ts';
import type { TrackingData } from '../../../server/src/tracking-routes.ts';
import { codeFor } from '../settings/tracking-code.ts';
import { trackingWords } from '../settings/tracking-words.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { SetupButtons, setupForm, SetupLayout, SkipButton } from './layout.tsx';

/** Switches on website tracking. The rest of its settings can stay as they are. */
export function WebsiteStep({ onDone }: { onDone: () => void }) {
  const text = useWords(words);
  const tracking = useApi<TrackingData>('/tracking');
  return (
    <SetupLayout title={text.setupStep.website} intro={text.setupWebsiteText}>
      <div className={setupForm}>
        <Content {...tracking} kind="form">
          {(data) => (
            <WebsiteForm
              key={`${data.on.version} ${data.websites.version}`}
              data={data}
              onDone={onDone}
            />
          )}
        </Content>
      </div>
    </SetupLayout>
  );
}

const namesIn = (rows: string[]) => rows.map((row) => row.trim()).filter(Boolean);

/**
 * Only what is not in .env can change. On needs at least one website, because without one nothing
 * counts.
 */
function WebsiteForm({ data, onDone }: { data: TrackingData; onDone: () => void }) {
  const text = useWords(words);
  const own = useWords(trackingWords);
  const isNew = !data.on.inEnv && data.on.version === 0;
  // Who comes here for the first time wants it on, or skips the step.
  const [on, setOn] = useState(isNew || data.on.value === 'on');
  const [websites, setWebsites] = useState(() => {
    const saved = namesIn(data.websites.value.split(','));
    return saved.length ? saved : [''];
  });
  const [errors, setErrors] = useState<Record<number, string>>({});
  const { busy, run, problem, clear } = useTask();

  const save = async () => {
    const names = namesIn(websites);
    const wrong = data.websites.inEnv
      ? {}
      : Object.fromEntries(
          websites.flatMap((row, index) =>
            (row.trim() && !readWebsite(row)) || (on && !names.length && index === 0)
              ? [[index, text.notWebsite]]
              : [],
          ),
        );
    setErrors(wrong);
    if (Object.keys(wrong).length) {
      return;
    }
    // Also when nothing changed, because the step is done once this is saved.
    const json = {
      ...(!data.on.inEnv && { on: { value: on ? 'on' : 'off', version: data.on.version } }),
      ...(!data.websites.inEnv && {
        websites: { value: names.join(', '), version: data.websites.version },
      }),
    };
    if (Object.keys(json).length) {
      await api('/tracking', { method: 'PUT', json });
    }
    onDone();
  };

  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        void run(save);
      }}
    >
      {problem && <Notice tone="bad" title={problem} />}
      {data.on.inEnv && <Notice>{text.fromEnv('TRACKING')}</Notice>}
      {data.websites.inEnv && <Notice>{text.fromEnv('TRACKING_WEBSITES')}</Notice>}
      {(data.on.inEnv || data.websites.inEnv) && (
        <Details
          items={[
            ...(data.on.inEnv ? [{ name: own.on, value: on ? text.isOn : text.isOff }] : []),
            ...(data.websites.inEnv
              ? [{ name: own.websites, value: <bdi>{data.websites.value || own.noWebsites}</bdi> }]
              : []),
          ]}
        />
      )}
      {!data.on.inEnv && (
        <Switch
          label={own.on}
          hint={text.setupTrackingHint}
          on={on}
          onChange={(on) => {
            clear();
            setErrors({});
            setOn(on);
          }}
        />
      )}
      {on && !data.websites.inEnv && (
        <RowsField
          label={own.websites}
          hint={own.websitesHint}
          rowLabel={text.website}
          addLabel={text.addWebsite}
          most={mostWebsites}
          rows={websites}
          rowErrors={errors}
          onChange={(rows) => {
            clear();
            setErrors({});
            setWebsites(rows);
          }}
        />
      )}
      {on && (
        <Section title={own.code} intro={own.codeIntro}>
          <Code stacked label={own.copyCode}>
            {codeFor(data.script)}
          </Code>
        </Section>
      )}
      <SetupButtons>
        <Button size="large" busy={busy}>
          {text.saveAndContinue}
        </Button>
        {isNew && <SkipButton />}
      </SetupButtons>
    </form>
  );
}
