import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import {
  useUser,
  type FieldTypes,
  type OpenEmail,
  type PartPlaces,
  type Parts,
} from '@vocator/plugin-kit/screen';
import { Loading, Notice, Section, useLanguage, useWords } from '@vocator/ui-kit';

import type { Plugin } from './app.tsx';
import { ErrorBoundary } from './error-boundary.tsx';
import { sure } from './sure.ts';
import { useNewest } from './use-newest.ts';
import { words } from './words.ts';

/** A part that a plugin adds to a page. */
export interface AddedPart<Place extends keyof PartPlaces> {
  /** Such as `hello:greetings`, so it is never the same as one of Vocator or of another plugin. */
  id: string;
  title: string;
  description?: string;
  /** The title of the plugin. */
  pluginName: string;
  /** What the plugin exports for it. Empty while its code loads, and when that failed. */
  code?: PartPlaces[Place];
  failed: boolean;
}

/** What a plugin exports for pages that Vocator already has. */
interface Loaded {
  parts: Parts;
  fieldTypes: FieldTypes;
}

interface Known {
  plugins: Plugin[];
  loaded: Record<string, Loaded | 'failed'>;
  load: (plugin: Plugin) => void;
}

const PartsContext = createContext<Known>({ plugins: [], loaded: {}, load: () => {} });

/** Knows which plugins add a part to a page. Their code only loads when someone opens that page. */
export function PluginPartsProvider({
  plugins,
  children,
}: {
  plugins: Plugin[];
  children: ReactNode;
}) {
  const [loaded, setLoaded] = useState<Known['loaded']>({});
  const [load] = useState(() => {
    const started = new Set<string>();
    return ({ id, screen }: Plugin) => {
      if (started.has(id)) {
        return;
      }
      started.add(id);
      import(/* @vite-ignore */ sure(screen)).then(
        ({ parts = {}, fieldTypes = {} }) =>
          setLoaded((all) => ({ ...all, [id]: { parts, fieldTypes } })),
        () => setLoaded((all) => ({ ...all, [id]: 'failed' })),
      );
    };
  });
  const known = useMemo(() => ({ plugins, loaded, load }), [plugins, loaded, load]);
  return (
    <PartsContext value={known}>
      {plugins
        .filter(({ id, style }) => style && id in loaded)
        .map(({ id, style }) => (
          <link key={id} rel="stylesheet" href={sure(style)} precedence="default" />
        ))}
      {children}
    </PartsContext>
  );
}

/** The parts of plugins for a place, by the title of the plugin. They come after those of Vocator. */
export function usePluginParts<Place extends keyof PartPlaces>(place: Place): AddedPart<Place>[] {
  const { loaded, load } = useContext(PartsContext);
  const { language } = useLanguage();
  const here = usePluginsWith(place);
  const ids = here.map(({ plugin }) => plugin.id).join();
  const now = useNewest({ here, load });
  useEffect(() => now.current.here.forEach(({ plugin }) => now.current.load(plugin)), [ids, now]);

  return here.flatMap(({ plugin, parts }) =>
    parts.map(({ key, title, titles, description, descriptions }) => {
      const all = loaded[plugin.id];
      const code =
        all === 'failed' ? undefined : (all?.parts[key] as PartPlaces[Place] | undefined);
      return {
        ...{ id: `${plugin.id}:${key}`, title: titles[language] ?? title },
        description: descriptions?.[language] ?? description,
        ...{ pluginName: plugin.title, code, failed: Boolean(all) && !code },
      };
    }),
  );
}

/** The plugins with a part for this place that this person may see. It does not load their code. */
function usePluginsWith(place: keyof PartPlaces) {
  const { plugins } = useContext(PartsContext);
  const { admin, may } = useUser();
  return plugins
    .filter(({ screen, error }) => screen && !error)
    .map((plugin) => ({
      plugin,
      parts: plugin.parts.filter(
        ({ place: other, permission }) =>
          other === place && (permission ? may(permission) : place !== 'settings.page' || admin),
      ),
    }))
    .filter(({ parts }) => parts.length)
    .toSorted((one, other) => one.plugin.title.localeCompare(other.plugin.title));
}

/** The plugins with pages in the settings, with the title of each page. */
export function usePluginSettings() {
  const { language } = useLanguage();
  return usePluginsWith('settings.page').map(({ plugin: { id, title }, parts }) => ({
    ...{ id, title },
    pages: parts.map(({ key, title, titles }) => ({ key, title: titles[language] ?? title })),
  }));
}

/** The types of contact fields of the plugins that run now. */
export function useFieldTypes() {
  const { plugins } = useContext(PartsContext);
  const { language } = useLanguage();
  return plugins
    .filter(({ screen, error }) => screen && !error)
    .flatMap(({ id, title: pluginName, titles: names, fieldTypes }) =>
      fieldTypes.map(({ key, title, titles, base }) => ({
        ...{ id: `${id}:${key}`, title: titles[language] ?? title, base },
        pluginName: names[language] ?? pluginName,
      })),
    );
}

/** The ways to compare fields in duplicate rules, of the plugins that run now. */
export function useComparisons() {
  const { plugins } = useContext(PartsContext);
  const { language } = useLanguage();
  return plugins
    .filter(({ error }) => !error)
    .flatMap(({ id, title: pluginName, titles: names, comparisons }) =>
      comparisons.map(({ key, title, titles, types }) => ({
        ...{ id: `${id}:${key}`, title: titles[language] ?? title, types },
        pluginName: names[language] ?? pluginName,
      })),
    );
}

/** Where people can import contacts from, of the plugins that run now. */
export function useImportSources() {
  const { plugins } = useContext(PartsContext);
  const { language } = useLanguage();
  return plugins
    .filter(({ error }) => !error)
    .flatMap(({ id, title: pluginName, titles: names, importSources }) =>
      importSources.map(({ key, title, titles, permission }) => ({
        ...{ id: `${id}:${key}`, title: titles[language] ?? title, permission },
        pluginName: names[language] ?? pluginName,
      })),
    );
}

/** What plugins can add to the timeline of a contact. */
export function useContactEventTypes() {
  const { plugins } = useContext(PartsContext);
  const { language } = useLanguage();
  return plugins.flatMap(({ id, title: pluginName, titles: names, contactEvents }) =>
    contactEvents.map(({ key, title, titles }) => ({
      ...{ id: `${id}:${key}`, title: titles[language] ?? title },
      pluginName: names[language] ?? pluginName,
    })),
  );
}

/** The titles of the spam checks of plugins, by their ID. */
export function useSpamChecks() {
  const { plugins } = useContext(PartsContext);
  const { language } = useLanguage();
  return new Map(
    plugins.flatMap(({ id, spamChecks }) =>
      spamChecks.map(({ key, title, titles }) => [`${id}:${key}`, titles[language] ?? title]),
    ),
  );
}

/** What this person can do with many contacts at once, from the plugins that run now. */
export function useContactActions() {
  const { plugins } = useContext(PartsContext);
  const { language } = useLanguage();
  const { may } = useUser();
  return plugins
    .filter(({ error }) => !error)
    .flatMap(({ id, title: pluginName, titles: names, contactActions }) =>
      contactActions
        .filter(({ permission }) => !permission || may(permission))
        .map(({ key, title, titles }) => ({
          ...{ id: `${id}:${key}`, title: titles[language] ?? title },
          pluginName: names[language] ?? pluginName,
        })),
    );
}

/** What the plugins that run now put in the bin. */
export function usePluginBinKinds() {
  const { plugins } = useContext(PartsContext);
  return plugins.filter(({ error }) => !error).flatMap(({ binKinds = [] }) => binKinds);
}

/** What plugins can do after someone sent a form. Not everyone may add each of them. */
export function useFormActionKinds() {
  const { plugins } = useContext(PartsContext);
  const { language } = useLanguage();
  const { may } = useUser();
  return plugins
    .filter(({ error }) => !error)
    .flatMap(({ id, title: pluginName, titles: names, formActions = [] }) =>
      formActions.map(({ key, title, titles, permission, needsContact, fields }) => ({
        ...{ plugin: id, key, needsContact, title: titles[language] ?? title },
        ...{ pluginName: names[language] ?? pluginName, mayAdd: !permission || may(permission) },
        fields: fields.map((field) => ({
          ...field,
          title: field.titles[language] ?? field.title,
        })),
      })),
    );
}

/** The kinds of files that this person can export contacts to, from the plugins that run now. */
export function useExportFormats() {
  const { plugins } = useContext(PartsContext);
  const { language } = useLanguage();
  const { may } = useUser();
  return plugins
    .filter(({ error }) => !error)
    .flatMap(({ id, title: pluginName, titles: names, exportFormats }) =>
      exportFormats
        .filter(({ permission }) => !permission || may(permission))
        .map(({ key, title, titles, extension }) => ({
          ...{ id: `${id}:${key}`, title: titles[language] ?? title, extension },
          pluginName: names[language] ?? pluginName,
        })),
    );
}

/** What a plugin shows for a type of field. Nothing when the plugin is not there or did not load. */
export function useFieldType(type: string | null) {
  const { plugins, loaded, load } = useContext(PartsContext);
  const [id, key = ''] = type?.split(':') ?? [];
  const plugin = plugins.find(
    (one) =>
      one.id === id &&
      one.screen &&
      !one.error &&
      one.fieldTypes.some((known) => known.key === key),
  );
  useEffect(() => {
    if (plugin) {
      load(plugin);
    }
  }, [plugin, load]);
  if (!plugin) {
    return {};
  }
  const all = loaded[plugin.id];
  return { loading: !all, code: all === 'failed' ? undefined : all?.fieldTypes[key] };
}

/** Goes around what a plugin shows, so a mistake in it never takes the rest of the page along. */
export function PartFrame({
  part: { code, failed, pluginName },
  retryOn,
  children,
}: {
  part: Pick<AddedPart<keyof PartPlaces>, 'failed' | 'pluginName'> & {
    /** Empty while it loads. */
    code?: unknown;
  };
  retryOn?: unknown;
  children: ReactNode;
}) {
  const text = useWords(words);
  const problem = (
    <Notice tone="bad" title={text.screenFailed(pluginName)}>
      {text.screenFailedText}
    </Notice>
  );
  if (failed) {
    return problem;
  }
  if (!code) {
    return <Loading />;
  }
  return (
    <ErrorBoundary instead={problem} retryOn={retryOn}>
      {children}
    </ErrorBoundary>
  );
}

/** What plugins add below everything that Vocator shows on a page, each with its own title. */
export function AddedSections({ place }: { place: 'account.section' | 'users.section' }) {
  return usePluginParts(place).map((part) => (
    <Section key={part.id} title={part.title}>
      <PartFrame part={part}>{part.code && <part.code.Part />}</PartFrame>
    </Section>
  ));
}

/** What plugins add below the editor of an email. */
export function EmailSections({ id, name }: OpenEmail) {
  const email = useMemo(() => ({ id, name }), [id, name]);
  return usePluginParts('email.section').map((part) => (
    <div key={part.id} className="mt-8">
      <Section title={part.title}>
        <PartFrame part={part} retryOn={email}>
          {part.code && <part.code.Part email={email} />}
        </PartFrame>
      </Section>
    </div>
  ));
}
