import type { Database } from '@vocator/plugin-kit/server'
import { Router } from 'express'
import type { Kysely } from 'kysely'
import { z } from 'zod'
import { readFields, type ContactField } from './contact-fields.ts'
import { readEntrySource } from './entry-values.ts'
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
  /** For an answer: the form that asks for it. Another form can have a question with the same name. */
  form?: { id: string; name: string }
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
  date: '17 May 1990',
  'date-time': '17 May 2026, 14:30',
  'yes-no': 'Yes',
  email: 'noor@example.com',
  phone: '+31 20 794 0000',
  url: 'https://example.com',
}

/** An example for a type of field without options. */
export const sampleOf = (type: ContactField['type']) =>
  type === 'number' ? '5' : type === 'choice' || type === 'choices' ? '' : samples[type]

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

/** What belongs to one email that someone gets. */
export const viewLink = 'email:view_online_link'
export const unsubscribeLink = 'email:unsubscribe_link'
const email = (publicUrl: string): MergeSource => ({
  ...{ id: 'email', title: 'This email', titles: { nl: 'Deze e-mail' } },
  fields: [
    {
      ...{ id: viewLink, title: 'View online link', titles: { nl: 'Link naar de online versie' } },
      sample: viewAddress(publicUrl, exampleCode),
    },
    {
      ...{ id: unsubscribeLink, title: 'Unsubscribe link', titles: { nl: 'Link om uit te schrijven' } },
      sample: unsubscribeAddress(publicUrl, exampleCode),
    },
  ],
})

/** The page with an email as someone got it. */
export const viewAddress = (publicUrl: string, code: string) =>
  `${publicUrl.replace(/\/$/, '')}/v/${code}`
/** The page where this person unsubscribes. */
export const unsubscribeAddress = (publicUrl: string, code: string) =>
  `${publicUrl.replace(/\/$/, '')}/unsubscribe/${code}`
/** The links of an email that belong to one person. */
export const linksFor = (publicUrl: string, code: string) => ({
  [viewLink]: viewAddress(publicUrl, code),
  [unsubscribeLink]: unsubscribeAddress(publicUrl, code),
})
/** For previews and tests, which nobody can open online. */
export const exampleCode = 'example'

/** All sources: contacts, the email itself, those of plugins that run now, and the answers of forms. */
export async function readSources(
  db: Kysely<Database>,
  ofPlugins: MergeSource[],
  publicUrl = '',
): Promise<MergeSource[]> {
  const own = standard.map(([name, title, nl, sample]) => ({
    ...{ id: `contact:${name}`, title, titles: { nl }, sample },
  }))
  const fields = [...own, ...(await readFields(db)).flatMap(fromField)]
  return [
    { id: 'contact', title: 'Contact', titles: { nl: 'Contact' }, fields },
    email(publicUrl),
    ...ofPlugins,
    // Last, because there can be many forms.
    await readEntrySource(db),
  ]
}

/** What a merge tag can be, to find those that are not. */
export async function readKnown(
  db: Kysely<Database>,
  ofPlugins: MergeSource[],
): Promise<KnownFields> {
  const sources = await readSources(db, ofPlugins)
  return { ids: new Set(sources.flatMap(({ fields }) => fields.map(({ id }) => id))) }
}

/** The made-up person of previews and tests. */
export async function readSample(
  db: Kysely<Database>,
  ofPlugins: MergeSource[],
  publicUrl: string,
): Promise<Person> {
  const sources = await readSources(db, ofPlugins, publicUrl)
  return Object.fromEntries(
    sources.flatMap(({ fields }) => fields.map(({ id, sample }) => [id, sample])),
  )
}

/** Whoever makes emails can use every field, also a sensitive one. They never see a value here. */
const reader = guard(({ user }) => {
  if (!user.may('emails.view') && !user.may('patterns.view')) throw notAllowed()
})

const For = z.object({ campaign: z.uuid().optional() })

/**
 * What the editor offers, at `/auth/api/merge-sources`. For an email in a campaign, that is also what
 * comes with the start of it.
 */
export function mergeSourcesRouter(
  db: Kysely<Database>,
  ofPlugins: MergeSource[],
  ofCampaign: (id: string) => Promise<MergeSource[]>,
) {
  const router = Router()
  router.get('/', reader, async ({ user, query }, response) => {
    const { campaign } = For.parse(query)
    const sources = [
      ...(campaign && user.may('campaigns.view') ? await ofCampaign(campaign) : []),
      ...(await readSources(db, ofPlugins)),
    ]
    response.json(
      sources.map((source) => ({
        ...source,
        fields: source.fields.map(({ sample: _, ...field }) => field),
      })),
    )
  })
  return router
}
