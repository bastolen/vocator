import { CampaignContent, type CampaignStep } from '../../campaign-content.ts'
import { newRevision, past, pick, since, type Tool } from '../tool.ts'
import { subjects } from '../words.ts'

const office = { days: [1, 2, 3, 4, 5], from: '09:00', to: '17:00' }

export default {
  title: 'Campaigns',
  description: 'Drafts that start with a form, some with a split. Add forms and emails first.',
  order: 8,
  count: 9,
  async add(db, count) {
    const users = await db.selectFrom('users').select('id').where('active', '=', true).execute()
    const emails = await db.selectFrom('emails').select('id').limit(100).execute()
    const forms = await db.selectFrom('forms').select('id').limit(100).execute()
    const id = () => crypto.randomUUID().replaceAll('-', '')
    const email = (): CampaignStep => ({
      ...{ id: id(), type: 'email', settings: emails.length ? { email: pick(emails).id } : {} },
      ...(Math.random() < 0.3 && {
        when: { type: 'after', amount: 2, unit: 'hours', only: office },
      }),
    })
    const wait = (): CampaignStep => ({
      ...{ id: id(), type: 'wait' },
      settings: { for: 'period', amount: pick([1, 2, 3, 7]), unit: 'days' },
    })
    /** Half of the people on each path, and the second path goes on at the last step of the first. */
    const split = (): CampaignStep => {
      const last = email()
      return {
        ...{ id: id(), type: 'random' },
        settings: {
          paths: [
            { id: 'first', percent: 50 },
            { id: 'second', percent: 50 },
          ],
        },
        paths: [
          { id: 'first', steps: [email(), last] },
          { id: 'second', steps: [wait()], to: last.id },
        ],
      }
    }
    const campaigns = Array.from({ length: count }, (_, n) => {
      const maker = users.length ? pick(users).id : null
      const createdAt = past()
      return {
        name: pick(subjects),
        draft: CampaignContent.parse({
          format: 1,
          start: { type: 'form', ...(forms.length && { form: pick(forms).id }) },
          steps: Array.from({ length: 1 + (n % 4) }, () => [email(), wait()])
            .flat()
            .slice(0, -1)
            .concat(n % 3 === 1 ? split() : []),
        }),
        ...{ revision: newRevision(), createdBy: maker, changedBy: maker, createdAt },
        changedAt: since(createdAt),
      }
    })
    await db.insertInto('campaigns').values(campaigns).execute()
  },
} satisfies Tool
