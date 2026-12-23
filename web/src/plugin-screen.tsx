import { Loading, Notice, useWords } from '@vocator/ui-kit'
import { Component, lazy, Suspense, useState, type ReactNode } from 'react'
import type { Plugin } from './app.tsx'
import { words } from './words.ts'

/** Fetches a plugin's screen from the server and shows it. */
export function PluginScreen({ plugin }: { plugin: Plugin }) {
  const [Screen] = useState(() => lazy(() => import(/* @vite-ignore */ plugin.screen!)))
  const text = useWords(words)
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
  )
}

/** Keeps the rest of Vocator working when a plugin's screen crashes. */
class ErrorBoundary extends Component<{ instead: ReactNode; children: ReactNode }> {
  override state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  override render() {
    return this.state.failed ? this.props.instead : this.props.children
  }
}
