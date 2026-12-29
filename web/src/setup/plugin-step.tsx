import { useEffect, useState } from 'react';

import { useApi, type SetupSteps } from '@vocator/plugin-kit/screen';
import { Button, Content, useLanguage, useWords } from '@vocator/ui-kit';

import type { SetupStep } from '../../../server/src/setup.ts';
import type { Plugin } from '../app.tsx';
import { PartFrame } from '../plugin-parts.tsx';
import { words } from '../words.ts';
import { SetupButtons, setupForm, SetupLayout, SkipButton, useStepName } from './layout.tsx';

/** A step that a plugin adds. Whatever goes wrong in it, someone can still go on. */
export function PluginStep({ step, onDone }: { step: SetupStep; onDone: () => void }) {
  const text = useWords(words);
  const stepName = useStepName();
  const { language } = useLanguage();
  const plugins = useApi<Plugin[]>('/plugins');
  const [id, key = ''] = step.key.split(':');
  return (
    <SetupLayout title={stepName(step)}>
      <div className={setupForm}>
        <Content {...plugins} kind="form">
          {(plugins) => {
            const plugin = plugins.find((known) => known.id === id);
            return (
              <Loaded
                screen={plugin?.screen}
                style={plugin?.style}
                stepKey={key}
                pluginName={plugin?.titles[language] ?? plugin?.title ?? stepName(step)}
                onDone={onDone}
              />
            );
          }}
        </Content>
        <SetupButtons>
          {step.done ? (
            <Button size="large" onClick={onDone}>
              {text.continue}
            </Button>
          ) : (
            <SkipButton />
          )}
        </SetupButtons>
      </div>
    </SetupLayout>
  );
}

function Loaded({
  screen,
  style,
  stepKey,
  pluginName,
  onDone,
}: {
  screen?: string | null;
  style?: string | null;
  stepKey: string;
  pluginName: string;
  onDone: () => void;
}) {
  const [code, setCode] = useState<SetupSteps[string] | 'failed'>();
  useEffect(() => {
    let isOpen = true;
    const load = async () => {
      const { setupSteps } = (await import(/* @vite-ignore */ screen ?? '')) as {
        setupSteps?: SetupSteps;
      };
      return setupSteps?.[stepKey] ?? 'failed';
    };
    void load()
      .catch(() => 'failed' as const)
      .then((code) => isOpen && setCode(code));
    return () => {
      isOpen = false;
    };
  }, [screen, stepKey]);
  const failed = code === 'failed';
  const Step = failed ? undefined : code?.Step;
  return (
    <>
      {style && <link rel="stylesheet" href={style} precedence="default" />}
      <PartFrame part={{ pluginName, failed, code: Step }}>
        {Step && <Step onDone={onDone} />}
      </PartFrame>
    </>
  );
}
