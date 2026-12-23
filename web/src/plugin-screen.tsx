import { Component, lazy, Suspense, useState, type ReactNode } from 'react'
import type { Plugin } from './app.tsx'

/** Fetches a plugin's screen from the server and shows it. */
export function PluginScreen({ plugin }: { plugin: Plugin }) {
  const [Screen] = useState(() => lazy(() => import(/* @vite-ignore */ plugin.screen!)))
  return (
    <ErrorBoundary title={plugin.title}>
      {plugin.style && <link rel="stylesheet" href={plugin.style} precedence="default" />}
      <Suspense>
        <Screen />
      </Suspense>
    </ErrorBoundary>
  )
}

/** Keeps the rest of Vocator working when a plugin's screen crashes. */
class ErrorBoundary extends Component<{ title: string; children: ReactNode }> {
  override state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  override render() {
    if (!this.state.failed) return this.props.children
    return (
      <p className="p-8 text-danger">
        {this.props.title} could not be shown. Reload the page, or ask the maker of this plugin for
        help.
      </p>
    )
  }
}
