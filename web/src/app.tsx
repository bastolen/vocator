import { useApi } from '@vocator/plugin-kit/screen'
import { Content, Page, SkipLink, TopMenu, useLanguage, useWords } from '@vocator/ui-kit'
import { useEffect, useRef } from 'react'
import { Link, Route, Routes, useLocation } from 'react-router'
import { PluginScreen } from './plugin-screen.tsx'
import { PluginsPage } from './plugins-page.tsx'
import { words } from './words.ts'

export interface Plugin {
  packageName: string
  version: string
  id: string
  title: string
  titles: Record<string, string>
  error: string | null
  screen: string | null
  style: string | null
}

export function App() {
  const text = useWords(words)
  const { language } = useLanguage()
  const loaded = useApi<Plugin[]>('/plugins')
  const plugins = loaded.data?.map((plugin) => ({
    ...plugin,
    title: plugin.titles[language] ?? plugin.title,
  }))

  // On a new screen, start reading at its top instead of at the link that is gone.
  const content = useRef<HTMLElement>(null)
  const { pathname } = useLocation()
  const shown = useRef(pathname)
  useEffect(() => {
    if (shown.current !== pathname) content.current?.focus()
    shown.current = pathname
  }, [pathname])

  const withScreen = plugins?.filter((plugin) => plugin.screen && !plugin.error) ?? []
  return (
    <div className="flex min-h-screen flex-col">
      <SkipLink to="content" />
      <TopMenu
        logo={
          <Link to="/" className="shrink-0">
            <img src="/logo.svg" alt="Vocator" className="h-6" />
          </Link>
        }
        items={[{ to: '/', title: text.plugins }]}
        pluginItems={withScreen.map(({ id, title }) => ({ to: `/plugins/${id}`, title }))}
      />
      <main ref={content} id="content" tabIndex={-1} className="min-w-0 grow outline-none">
        {plugins ? (
          <Routes>
            <Route index element={<PluginsPage plugins={plugins} />} />
            {withScreen.map((plugin) => (
              <Route
                key={plugin.id}
                path={`/plugins/${plugin.id}/*`}
                element={<PluginScreen key={plugin.id} plugin={plugin} />}
              />
            ))}
            <Route path="*" element={<Page title={text.noPage} back="/" />} />
          </Routes>
        ) : (
          <div className="p-14 max-sm:p-4">
            <Content {...loaded}>{() => null}</Content>
          </div>
        )}
      </main>
    </div>
  )
}
