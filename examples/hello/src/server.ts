import type { ServerPlugin } from '@vocator/plugin-kit/server'
import { sql } from 'kysely'
import { z } from 'zod'

const Query = z.object({ name: z.string().min(1) })

const plugin: ServerPlugin = ({ router, db }) => {
  // GET /api/plugins/hello/greeting?name=Bas
  router.get('/greeting', async (request, response) => {
    const { name } = Query.parse(request.query)
    const { rows } = await sql<{ now: Date }>`select now()`.execute(db)
    response.json({ message: `Hello ${name}`, databaseTime: rows[0]!.now })
  })
}

export default plugin
