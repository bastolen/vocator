import { randomBytes } from 'node:crypto'
import { readPerson } from '../../merge-values.ts'
import type { SentStatus } from '../../sending.ts'
import { pick, random, since, type Tool } from '../tool.ts'

const problems = { failed: 'address', unclear: 'timeout' } as const

export default {
  title: 'Sent emails',
  description: 'Published emails that contacts got. It sends nothing.',
  order: 7,
  count: 100,
  async add(db, count) {
    const versions = await db
      .selectFrom('emailVersions')
      .innerJoin('emails', 'emails.id', 'emailId')
      .innerJoin('emailVersionHtml', 'versionId', 'emailVersions.id')
      .distinctOn('emailVersions.id')
      .select(['emailId', 'name', 'number', 'content', 'htmlId', 'emailVersions.createdAt'])
      .orderBy('emailVersions.id')
      .orderBy('emailVersionHtml.id', 'desc')
      .execute()
    const contacts = await db
      .selectFrom('contacts')
      .select(['id', 'email'])
      .where('email', 'is not', null)
      .limit(count)
      .execute()
    const users = await db.selectFrom('users').select(['id', 'name']).execute()
    if (!versions.length || !contacts.length || !users.length) return 0
    const used = ['contact:first_name', 'contact:last_name', 'contact:email']
    const tools = { values: new Map(), timeZone: async () => 'UTC' }
    for (let n = 0; n < count; n++) {
      const [version, contact, user] = [pick(versions), pick(contacts), pick(users)]
      const { emailId, name, number, htmlId } = version
      const status: SentStatus = n % 20 === 19 ? 'unclear' : n % 10 === 9 ? 'failed' : 'sent'
      const problem = status === 'sent' ? null : problems[status as keyof typeof problems]
      const went = status !== 'failed'
      const at = since(version.createdAt)
      const id = crypto.randomUUID()
      const filled = went ? await readPerson(db, contact.id, used, tools) : {}
      await db
        .insertInto('sentEmails')
        .values({
          ...{ id, contactId: contact.id, emailId, name, version: number, address: contact.email },
          ...{ htmlId: went ? htmlId : null, filled: JSON.stringify(filled) },
          ...(went && { subject: JSON.stringify(version.content.subject) }),
          source: JSON.stringify({ type: 'user', ...user }),
          ...{ code: randomBytes(24).toString('base64url'), status, problem, tries: 1 + random(2) },
          ...{ createdAt: at, tryAt: at, startedAt: at, endedAt: at },
        })
        .execute()
      const email = { id: emailId, name, version: number, sent: id }
      await db
        .insertInto('contactEvents')
        .values({
          ...{ contactId: contact.id, kind: `email.${status}`, at, userId: user.id },
          details: { email, ...(problem && { problem }) },
        })
        .execute()
    }
  },
} satisfies Tool
