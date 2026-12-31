import { lazy, Suspense, useState } from 'react';
import { useLocation } from 'react-router';

import { Loading } from '@vocator/ui-kit';

import type { Plugin } from './app.tsx';
import { ErrorBoundary } from './error-boundary.tsx';
import { CrashedScreen } from './error-page.tsx';
import { sure } from './sure.ts';

/** Fetches a plugin's screen from the server and shows it. */
export function PluginScreen({ plugin }: { plugin: Plugin }) {
  const [Screen] = useState(() => lazy(() => import(/* @vite-ignore */ sure(plugin.screen))));
  const { key } = useLocation();
  return (
    <ErrorBoundary
      instead={(error) => <CrashedScreen error={error} plugin={plugin.title} />}
      retryOn={key}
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
