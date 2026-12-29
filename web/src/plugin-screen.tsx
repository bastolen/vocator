import { lazy, Suspense, useState } from 'react';

import { Loading, Notice, useWords } from '@vocator/ui-kit';

import type { Plugin } from './app.tsx';
import { ErrorBoundary } from './error-boundary.tsx';
import { sure } from './sure.ts';
import { words } from './words.ts';

/** Fetches a plugin's screen from the server and shows it. */
export function PluginScreen({ plugin }: { plugin: Plugin }) {
  const [Screen] = useState(() => lazy(() => import(/* @vite-ignore */ sure(plugin.screen))));
  const text = useWords(words);
  return (
    <ErrorBoundary
      instead={
        <div className="p-14 max-sm:p-4">
          <Notice tone="bad" title={text.screenFailed(plugin.title)}>
            {text.screenFailedText}
          </Notice>
        </div>
      }
    >
      {plugin.style && <link rel="stylesheet" href={plugin.style} precedence="default" />}
      <Suspense
        fallback={
          <div className="p-14 max-sm:p-4">
            <Loading />
          </div>
        }
      >
        <Screen />
      </Suspense>
    </ErrorBoundary>
  );
}
