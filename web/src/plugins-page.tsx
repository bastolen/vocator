import { Page } from '@vocator/plugin-kit/screen'
import type { Plugin } from './app.tsx'

export function PluginsPage({ plugins }: { plugins: Plugin[] }) {
  return (
    <Page title="Plugins">
      {plugins.length === 0 && <p>No plugins are installed yet.</p>}
      {plugins.map(({ packageName, version, title, error }) => (
        <section key={packageName} className="rounded-card bg-surface-tint p-6">
          <h2 className="font-display text-[26px] leading-[1.2] font-bold">{title}</h2>
          <p className="text-sm text-text-muted">
            {packageName} {version}
          </p>
          {error && <p className="mt-3 text-danger">Did not start. {error}</p>}
        </section>
      ))}
      <p className="text-text-muted">
        To add a plugin, run <code>vocator plugin add</code> with its name on your server, then
        restart Vocator.
      </p>
    </Page>
  )
}
