import { useUser, type PartPlaces, type Parts } from '@vocator/plugin-kit/screen'
import { Loading, Notice, useLanguage, useWords } from '@vocator/ui-kit'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Plugin } from './app.tsx'
import { ErrorBoundary } from './error-boundary.tsx'
import { words } from './words.ts'

/** A part that a plugin adds to a page. */
export interface AddedPart<Place extends keyof PartPlaces> {
  /** Such as `hello:greetings`, so it is never the same as one of Vocator or of another plugin. */
  id: string
  title: string
  /** The title of the plugin. */
  pluginName: string
  /** What the plugin exports for it. Empty while its code loads, and when that failed. */
  code?: PartPlaces[Place]
  failed: boolean
}

interface Known {
  plugins: Plugin[]
  loaded: Record<string, Parts | 'failed'>
  load: (plugin: Plugin) => void
}

const PartsContext = createContext<Known>({ plugins: [], loaded: {}, load: () => {} })

/** Knows which plugins add a part to a page. Their code only loads when someone opens that page. */
export function PluginPartsProvider({
  plugins,
  children,
}: {
  plugins: Plugin[]
  children: ReactNode
}) {
  const [loaded, setLoaded] = useState<Known['loaded']>({})
  const [load] = useState(() => {
    const started = new Set<string>()
    return ({ id, screen }: Plugin) => {
      if (started.has(id)) return
      started.add(id)
      import(/* @vite-ignore */ screen!).then(
        ({ parts = {} }) => setLoaded((all) => ({ ...all, [id]: parts })),
        () => setLoaded((all) => ({ ...all, [id]: 'failed' })),
      )
    }
  })
  return (
    <PartsContext value={{ plugins, loaded, load }}>
      {plugins
        .filter(({ id, style }) => style && id in loaded)
        .map(({ id, style }) => (
          <link key={id} rel="stylesheet" href={style!} precedence="default" />
        ))}
      {children}
    </PartsContext>
  )
}

/** The parts of plugins for a place, by the title of the plugin. They come after those of Vocator. */
export function usePluginParts<Place extends keyof PartPlaces>(place: Place): AddedPart<Place>[] {
  const { plugins, loaded, load } = useContext(PartsContext)
  const { language } = useLanguage()
  const { may } = useUser()
  const here = plugins
    .filter(({ screen, error }) => screen && !error)
    .map((plugin) => ({
      plugin,
      parts: plugin.parts.filter(
        ({ place: other, permission }) => other === place && (!permission || may(permission)),
      ),
    }))
    .filter(({ parts }) => parts.length)
    .toSorted((one, other) => one.plugin.title.localeCompare(other.plugin.title))
  const ids = here.map(({ plugin }) => plugin.id).join()
  useEffect(() => here.forEach(({ plugin }) => load(plugin)), [ids])

  return here.flatMap(({ plugin, parts }) =>
    parts.map(({ key, title, titles }) => {
      const all = loaded[plugin.id]
      const code = all === 'failed' ? undefined : (all?.[key] as PartPlaces[Place] | undefined)
      return {
        ...{ id: `${plugin.id}:${key}`, title: titles[language] ?? title },
        ...{ pluginName: plugin.title, code, failed: Boolean(all) && !code },
      }
    }),
  )
}

/** Goes around what a plugin shows, so a mistake in it never takes the rest of the page along. */
export function PartFrame({
  part: { code, failed, pluginName },
  retryOn,
  children,
}: {
  part: Pick<AddedPart<keyof PartPlaces>, 'code' | 'failed' | 'pluginName'>
  retryOn?: unknown
  children: ReactNode
}) {
  const text = useWords(words)
  const problem = (
    <Notice tone="bad" title={text.screenFailed(pluginName)}>
      {text.screenFailedText}
    </Notice>
  )
  if (failed) return problem
  if (!code) return <Loading />
  return (
    <ErrorBoundary instead={problem} retryOn={retryOn}>
      {children}
    </ErrorBoundary>
  )
}
