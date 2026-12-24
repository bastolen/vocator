import type { ServerPlugin } from '@vocator/plugin-kit/server'
import { sql, type Generated } from 'kysely'
import { z } from 'zod'
import { greetingBlock } from './greeting-block.ts'
import { welcomePattern } from './welcome-pattern.ts'

declare module '@vocator/plugin-kit/server' {
  interface Database {
    helloGreetings: { id: Generated<string>; name: string; userId: string }
  }
}

const Greeting = z.object({ name: z.string().min(1) })

const plugin: ServerPlugin = async ({
  router,
  db,
  migrate,
  allow,
  record,
  addEmailBlock,
  addEmailPattern,
}) => {
  addEmailBlock('greeting', greetingBlock)
  addEmailPattern('welcome', welcomePattern)

  await migrate({
    async '0001-greetings'(db) {
      await sql`
        create table hello_greetings (
          id uuid primary key default uuidv7(),
          name text not null,
          user_id uuid not null references users on delete cascade
        )`.execute(db)
    },
  })

  // GET /auth/api/plugins/hello/greetings
  // Every route starts with `allow`, or the plugin does not start. A role can have "hello.view" only
  // for its own greetings, so `reach` selects the right ones.
  router.get('/greetings', allow('hello.view'), async (request, response) => {
    const greetings = await db
      .selectFrom('helloGreetings')
      .select(['id', 'name'])
      .where(request.user.reach('hello.view', 'userId'))
      .orderBy('id', 'desc')
      .limit(10)
      .execute()
    response.json(greetings)
  })

  // POST /auth/api/plugins/hello/greetings
  router.post('/greetings', allow('hello.greet'), async (request, response) => {
    const { name } = Greeting.parse(request.body)
    // The greeting and its line in the activity log belong together: both are saved, or neither.
    await db.transaction().execute(async (transaction) => {
      const userId = request.user.id
      await transaction.insertInto('helloGreetings').values({ name, userId }).execute()
      await record(transaction, { kind: 'greeted', userId, subject: { name }, address: request.ip })
    })
    const { count } = await db
      .selectFrom('helloGreetings')
      .select((row) => row.fn.countAll<string>().as('count'))
      .executeTakeFirstOrThrow()
    response.json({ from: request.user.name, to: name, count: Number(count) })
  })
}

export default plugin
