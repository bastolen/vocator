import type { ApiRequest, Database } from '@vocator/plugin-kit/server'
import type { Kysely } from 'kysely'
import { z } from 'zod'
import { contactExample, saveAll, SentContact } from './api-contacts.ts'
import { refuse, type ApiErrorCode } from './api-errors.ts'
import { apiRequest, type ApiTools } from './api-request.ts'
import { eventFields, givenWith, learn, valuesIn } from './campaign-events.ts'

const Id = z.object({ id: z.uuid().describe('The ID of the campaign.') })
/** What other systems can do with campaigns. People make them in Vocator. */
export const campaignRequests = (tools: ApiTools): Record<string, ApiRequest> => ({
  'campaigns.start': apiRequest({
    ...{ method: 'POST', path: '/campaigns/{id}/runs', status: 200, reach: false },
    permission: ['campaigns.start', 'contacts.edit'],
    title: 'Start a campaign for a contact',
    description:
      'Adds or updates the contact, and starts the campaign for them. Vocator looks who it is in the same way as when you save contacts. Send an `Idempotency-Key`, so the same request sent twice starts one run. The steps do not happen during the request, but when the command `campaign:run` runs.',
    params: Id,
    body: z.strictObject({
      contact: SentContact,
      data: z
        .record(z.string(), z.unknown())
        .optional()
        .describe(
          'Anything that the campaign can use, such as an order. Values can be inside others. Only for a campaign that starts with `event`.',
        ),
    }),
    answer: z.object({
      contact: z.uuid().describe('The ID of the contact.'),
      status: z
        .enum(['started', 'kept', 'before', 'busy', 'not-live'])
        .describe(
          '`kept` starts after the pause. The others start no run: `before` is for who went through it already, `busy` for who is still in it, and `not-live` for a campaign that is not live.',
        ),
      run: z.uuid().nullable().describe('The ID of the run, when it started.'),
    }),
    example: {
      body: {
        contact: { email: contactExample.email, firstName: contactExample.firstName },
        data: { order: { number: '7001', total: 49.95 }, products: [{ name: 'Clay, 10 kg' }] },
      },
      answer: {
        ...{ contact: contactExample.id, status: 'started' },
        run: '0199f1e2-7d35-7c18-a0f4-3b9d5e6c2a81',
      },
    },
    async run({ app, db, params: { id }, body: { contact, data } }) {
      const { draft, live } = await oneCampaign(db, id)
      const { start } = live ?? draft
      if (data && start.type !== 'event') throw refuse('campaign-no-data')
      const [saved] = await saveAll(db, [contact], app, tools)
      if (!saved?.id || saved.status === 'refused') {
        const code = (saved?.problem ?? 'check-input') as ApiErrorCode
        const field = ['contact', saved?.field].filter(Boolean).join('.')
        throw refuse(code, { errors: [{ field, message: refuse(code).message }] })
      }
      const values = valuesIn(data ?? {})
      // Before it is live too, because that is when someone makes the steps.
      if (Object.keys(values).length) await learn(db, id, values, saved.id)
      const given =
        start.type === 'event' ? givenWith(await eventFields(db, id, start), values) : undefined
      const { result, run } = await tools.campaigns!.startWithApp(db, id, {
        ...{ contactId: saved.id, given, app: { id: app.id, name: app.name } },
        userId: app.user?.id,
      })
      return { contact: saved.id, status: result, run: run ?? null }
    },
  }),
})

async function oneCampaign(db: Kysely<Database>, id: string) {
  const row = await db
    .selectFrom('campaigns')
    .leftJoin('campaignVersions', 'campaignVersions.id', 'liveVersion')
    .select(['draft', 'campaignVersions.content as live'])
    .where('campaigns.id', '=', id)
    .executeTakeFirst()
  if (!row) throw refuse('no-campaign')
  return row
}
