import type { ServerPlugin } from '@vocator/plugin-kit/server'
import { sql, type Generated } from 'kysely'
import { z } from 'zod'

declare module '@vocator/plugin-kit/server' {
  interface Database {
    helloGreetings: { id: Generated<string>; name: string; userId: string }
  }
}

const Greeting = z.object({ name: z.string().min(1) })

const plugin: ServerPlugin = async ({ router, db, migrate, allow }) => {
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

  // POST /auth/api/plugins/hello/greetings
  router.post('/greetings', allow('hello.greet'), async (request, response) => {
    const { name } = Greeting.parse(request.body)
    await db.insertInto('helloGreetings').values({ name, userId: request.user.id }).execute()
    const { count } = await db
      .selectFrom('helloGreetings')
      .select((row) => row.fn.countAll<string>().as('count'))
      .executeTakeFirstOrThrow()
    response.json({ from: request.user.name, to: name, count: Number(count) })
  })
}

export default plugin
