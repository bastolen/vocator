/** Fills the empty database of `pnpm dev` with a few people and roles: `pnpm dev:examples`. */
import './development-database.ts'
import type { Permissions } from '@vocator/plugin-kit/server'
import { sql } from 'kysely'
import { hashPassword } from './passwords.ts'
import { openDatabase } from './start.ts'

/** Everyone below has it. They only exist while you work on Vocator. */
const examplePassword = 'ceramics on monday'

const roles: { name: string; description: string; permissions: Permissions }[] = [
  {
    name: 'Marketer',
    description: 'Builds campaigns and sends them',
    permissions: {
      ...{ 'emails.view': 'all', 'emails.edit': 'all', 'emails.delete': 'all' },
      'hello.greet': 'all',
    },
  },
  {
    name: 'Editor',
    description: 'Writes, but does not send',
    permissions: { 'emails.view': 'all', 'emails.edit': 'all' },
  },
  { name: 'Reader', description: 'Looks at results', permissions: { 'emails.view': 'all' } },
]

const people = [
  { name: 'Noor Bakker', role: 'Administrator', hoursAgo: 0 },
  { name: 'Lotte Smit', role: 'Marketer', hoursAgo: 0.2 },
  { name: 'Daan Visser', role: 'Marketer', hoursAgo: 20 },
  { name: 'Imani Boateng', role: 'Editor', hoursAgo: 120 },
  { name: 'Ruben de Boer', role: 'Reader', invited: true },
  { name: 'Fleur Hendriks', role: 'Editor', hoursAgo: 1200, active: false },
]

const db = await openDatabase()
if (await db.selectFrom('users').select('id').limit(1).executeTakeFirst()) {
  console.log(
    'There are users already, so nothing is added. `pnpm dev:reset` empties the database.',
  )
} else {
  await db.insertInto('roles').values(roles).execute()
  const password = await hashPassword(examplePassword)

  for (const { name, role, hoursAgo, invited, active = true } of people) {
    const { id: roleId } = await db
      .selectFrom('roles')
      .select('id')
      .where((row) => (role === 'Administrator' ? row('admin', '=', true) : row('name', '=', role)))
      .executeTakeFirstOrThrow()
    const email = `${name.split(' ')[0]!.toLowerCase()}@ateliernoord.example`
    const lastSeenAt = hoursAgo === undefined ? null : new Date(Date.now() - hoursAgo * 3_600_000)
    const user = await db
      .insertInto('users')
      .values({ name, email, roleId, active, lastSeenAt, invitedAt: new Date() })
      .returning('id')
      .executeTakeFirstOrThrow()
    if (invited) continue
    await sql`
      insert into user_logins (user_id, provider_id, account_id, password)
      values (${user.id}, 'credential', ${user.id}, ${password})`.execute(db)
  }
  console.log(`Sign in as noor@ateliernoord.example with the password: ${examplePassword}`)
}
await db.destroy()
