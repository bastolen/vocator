import { useState } from 'react';

import { api, useApi } from '@vocator/plugin-kit/screen';
import { Button, Content, Details, Notice, useWords } from '@vocator/ui-kit';

import {
  CountryField,
  TimeZoneField,
  useCountryName,
  zoneName,
  type Setting,
} from '../settings/general-fields.tsx';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { findCountry } from './find-country.ts';
import { SetupButtons, setupForm, SetupLayout } from './layout.tsx';

interface Basics {
  timeZone: Setting;
  country: Setting;
  countries: string[];
}

/** The time zone and the country of the general settings, filled in from the browser. */
export function BasicsStep({ onDone }: { onDone: () => void }) {
  const text = useWords(words);
  const basics = useApi<Basics>('/general');
  return (
    <SetupLayout title={text.setupStep.basics} intro={text.basicsText}>
      <div className={setupForm}>
        <Content {...basics} kind="form">
          {(data) => (
            <BasicsForm
              key={`${data.timeZone.version} ${data.country.version}`}
              data={data}
              onDone={onDone}
            />
          )}
        </Content>
      </div>
    </SetupLayout>
  );
}

function BasicsForm({ data, onDone }: { data: Basics; onDone: () => void }) {
  const text = useWords(words);
  const countryName = useCountryName();
  const { busy, run, problem, clear } = useTask();
  const isNew = ({ inEnv, version }: Setting) => !inEnv && version === 0;
  const [browserZone] = useState(() => new Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [timeZone, setTimeZone] = useState(
    isNew(data.timeZone) ? browserZone : data.timeZone.value,
  );
  const [country, setCountry] = useState(() =>
    isNew(data.country)
      ? findCountry(browserZone, navigator.language, data.countries)
      : data.country.value,
  );
  const fromEnv = [
    { name: 'TIME_ZONE', setting: data.timeZone, label: text.timeZone, show: zoneName },
    {
      name: 'DEFAULT_COUNTRY',
      setting: data.country,
      label: text.defaultCountry,
      show: countryName,
    },
  ].filter(({ setting }) => setting.inEnv);

  const save = async () => {
    // Also when nothing changed, because the step is done once both are saved.
    const json = {
      ...(!data.timeZone.inEnv && {
        timeZone: { value: timeZone, version: data.timeZone.version },
      }),
      ...(!data.country.inEnv && { country: { value: country, version: data.country.version } }),
    };
    if (Object.keys(json).length) {
      await api('/general', { method: 'PUT', json });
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
      {fromEnv.map(({ name }) => (
        <Notice key={name}>{text.fromEnv(name)}</Notice>
      ))}
      {fromEnv.length > 0 && (
        <Details
          items={fromEnv.map(({ label, setting, show }) => ({
            name: label,
            value: show(setting.value),
          }))}
        />
      )}
      {!data.timeZone.inEnv && (
        <TimeZoneField
          saved={data.timeZone.value}
          value={timeZone}
          hint={isNew(data.timeZone) ? text.fromBrowser : undefined}
          onChange={(value) => {
            clear();
            setTimeZone(value);
          }}
        />
      )}
      {!data.country.inEnv && (
        <CountryField
          countries={data.countries}
          value={country}
          onChange={(value) => {
            clear();
            setCountry(value);
          }}
        />
      )}
      {fromEnv.length < 2 && <p className="text-small text-text-muted">{text.basicsLater}</p>}
      <SetupButtons>
        <Button size="large" busy={busy}>
          {text.saveAndContinue}
        </Button>
      </SetupButtons>
    </form>
  );
}
