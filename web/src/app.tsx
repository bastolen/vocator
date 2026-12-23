import { api } from '@vocator/plugin-kit/screen'
import { useEffect, useState } from 'react'
import { NavLink, Route, Routes } from 'react-router'
import { PluginScreen } from './plugin-screen.tsx'
import { PluginsPage } from './plugins-page.tsx'

export interface Plugin {
  packageName: string
  version: string
  id: string
  title: string
  error: string | null
  screen: string | null
  style: string | null
}

export function App() {
  const [plugins, setPlugins] = useState<Plugin[]>()
  const [error, setError] = useState<string>()

  useEffect(() => {
    api<Plugin[]>('/plugins').then(setPlugins, (error) => setError(error.message))
  }, [])

  if (error) return <p className="p-8 text-danger">Vocator could not load. {error}</p>
  if (!plugins) return null

  const withScreen = plugins.filter((plugin) => plugin.screen && !plugin.error)
  return (
    <div className="flex min-h-screen flex-col sm:flex-row">
      <nav className="flex shrink-0 flex-col gap-1 bg-wine p-4 sm:w-56">
        <img src="/logo.svg" alt="Vocator" className="mb-6 h-8 self-start" />
        <MenuItem to="/" label="Plugins" />
        {withScreen.map(({ id, title }) => (
          <MenuItem key={id} to={`/plugins/${id}`} label={title} />
        ))}
      </nav>
      <main className="min-w-0 grow">
        <Routes>
          <Route index element={<PluginsPage plugins={plugins} />} />
          {withScreen.map((plugin) => (
            <Route
              key={plugin.id}
              path={`/plugins/${plugin.id}/*`}
              element={<PluginScreen key={plugin.id} plugin={plugin} />}
            />
          ))}
          <Route path="*" element={<p className="p-8">This page does not exist.</p>} />
        </Routes>
      </main>
    </div>
  )
}

function MenuItem({ to, label }: { to: string; label: string }) {
  return (
    <NavLink
      to={to}
      end={to === '/'}
      className="rounded-sharp px-3 py-2 text-[15px] leading-5 font-semibold text-petal outline-petal hover:text-plaster aria-[current=page]:bg-plaster aria-[current=page]:text-wine"
    >
      {label}
    </NavLink>
  )
}
