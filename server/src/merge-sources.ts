import type { Database } from '@vocator/plugin-kit/server'
import { Router } from 'express'
import type { Kysely } from 'kysely'
import { readFields, type ContactField } from './contact-fields.ts'
import type { KnownFields, Person } from './email-content.ts'
import { guard } from './guards.ts'
import { notAllowed } from './permissions.ts'

/** Something that an email can fill in for each person, such as `{{contact:first_name}}`. */
export interface MergeField {
  /** With the source in front of it. For the value of an option, `.value` is behind it. */
  id: string
  title: string
  titles: Record<string, string>
  /** What a preview and a test show. */
  sample: string
}

/** Where the data of a few fields comes from. Its id is what a merge tag starts with. */
export interface MergeSource {
  id: string
  title: string
  titles: Record<string, string>
  fields: MergeField[]
}

const standard: [name: string, title: string, dutch: string, sample: string][] = [
  ['first_name', 'First name', 'Voornaam', 'Noor'],
  ['last_name', 'Last name', 'Achternaam', 'Bakker'],
  ['email', 'Email address', 'E-mailadres', 'noor@example.com'],
  ['phone', 'Phone number', 'Telefoonnummer', '+31 20 794 0000'],
  ['external_id', 'External ID', 'Extern ID', 'C-1024'],
]

/** What the fields that Vocator starts with have in a preview. */
const readySamples: Record<string, string> = { city: 'Utrecht', country: 'NL', language: 'nl' }

const samples: Record<Exclude<ContactField['type'], 'choice' | 'choices' | 'number'>, string> = {
  text: 'Example',
  'long-text': 'An example of a longer text.',
  date: '1990-05-17',
  'date-time': '2026-05-17 14:30',
  'yes-no': 'Yes',
  email: 'noor@example.com',
  phone: '+31 20 794 0000',
  url: 'https://example.com',
}

/** Never the value of a real contact, so a sensitive field needs nothing special. */
function fromField({ name, title, type, options, least }: ContactField): MergeField[] {
  const id = `contact:${name}`
  if (type === 'choice' || type === 'choices') {
    const option = options.find(({ value }) => value === readySamples[name]) ?? options[0]
    return [
      { id, title, titles: {}, sample: option?.label ?? '' },
      { id: `${id}.value`, title, titles: {}, sample: option?.value ?? '' },
    ]
  }
  const sample = type === 'number' ? String(least ?? 5) : (readySamples[name] ?? samples[type])
  return [{ id, title, titles: {}, sample }]
}

/** All sources: contacts, and then those of plugins that run now. */
export async function readSources(
  db: Kysely<Database>,
  ofPlugins: MergeSource[],
): Promise<MergeSource[]> {
  const own = standard.map(([name, title, nl, sample]) => ({
    ...{ id: `contact:${name}`, title, titles: { nl }, sample },
  }))
  const fields = [...own, ...(await readFields(db)).flatMap(fromField)]
  return [{ id: 'contact', title: 'Contact', titles: { nl: 'Contact' }, fields }, ...ofPlugins]
}

/** What a merge tag can be, to find those that are not. */
export async function readKnown(
  db: Kysely<Database>,
  ofPlugins: MergeSource[],
): Promise<KnownFields> {
  const sources = await readSources(db, ofPlugins)
  return {
    sources: new Set(sources.map(({ id }) => id)),
    ids: new Set(sources.flatMap(({ fields }) => fields.map(({ id }) => id))),
  }
}

/** The made-up person of previews and tests. */
export async function readSample(db: Kysely<Database>, ofPlugins: MergeSource[]): Promise<Person> {
  const sources = await readSources(db, ofPlugins)
  return Object.fromEntries(
    sources.flatMap(({ fields }) => fields.map(({ id, sample }) => [id, sample])),
  )
}

/** Whoever makes emails can use every field, also a sensitive one. They never see a value here. */
const reader = guard(({ user }) => {
  if (!user.may('emails.view') && !user.may('patterns.view')) throw notAllowed()
})

/** What the editor offers, at `/auth/api/merge-sources`. */
export function mergeSourcesRouter(db: Kysely<Database>, ofPlugins: MergeSource[]) {
  const router = Router()
  router.get('/', reader, async (_request, response) => {
    const sources = await readSources(db, ofPlugins)
    response.json(
      sources.map((source) => ({
        ...source,
        fields: source.fields.map(({ sample: _, ...field }) => field),
      })),
    )
  })
  return router
}
