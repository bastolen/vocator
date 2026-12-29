---
title: API
description: Let other systems send requests to your plugin.
sidebar:
  order: 8
---

With `addApiRequest`, [apps](../api/start.md) can send requests to your plugin. Vocator makes its
own requests in the same way. It takes care of the key, the permission, the limit, the errors, the log and
the documentation.

First let apps have a [permission](permissions.md) of your plugin, with `"api": true`:

```json title="package.json"
"permissions": [
  { "key": "view", "description": "See the greetings.", "api": true }
]
```

Then add the request. Describe what goes in and what comes out with [Zod](https://zod.dev):

```ts title="src/server.ts"
import { z } from 'zod';

addApiRequest('greetings.list', {
  method: 'GET',
  path: '/greetings',
  permission: 'hello.view',
  title: 'List greetings',
  description: 'Gives the last greetings, with the newest one first.',
  query: z.object({ size: z.coerce.number().int().min(1).max(100).default(10) }),
  answer: z.object({ data: z.array(z.object({ id: z.uuid(), name: z.string() })) }),
  run: async ({ db, query }) => ({
    data: await db
      .selectFrom('helloGreetings')
      .select(['id', 'name'])
      .orderBy('id', 'desc')
      .limit(query.size)
      .execute(),
  }),
});
```

This one is at `/api/v1/plugins/hello/greetings`.

| Setting                      | What it is for                                                                                                                                        |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `method` and `path`          | A path can have parts such as `/greetings/{id}`                                                                                                       |
| `permission`                 | What the app needs, or `null` when every app may do it. With a list, it needs all of them                                                             |
| `title` and `description`    | For the documentation, in English                                                                                                                     |
| `params`, `query` and `body` | What can be in the path, after the `?` and in the JSON. Anything else is refused with `check-input`                                                   |
| `answer`                     | What comes back. What is not in it never leaves Vocator. Without it, the answer is empty, with status 204                                             |
| `onlyReads`                  | `true` for a `POST` that changes nothing, such as a search for an email address. That does not belong in an address, because servers write those down |
| `status`                     | The status of the answer. Without it, 201 for a `POST` that changes something, and otherwise 200                                                      |
| `reach`                      | `false` when the request needs no `app.reach`, as below                                                                                               |
| `unlimited`                  | `true` leaves the request out of the [limit](../api/limits.md) of the app. Only for one that costs little work                                        |
| `example`                    | A `body` and an `answer` for the documentation                                                                                                        |
| `run`                        | Does it, and gives the answer                                                                                                                         |

Good to know:

- Use only the `db` that `run` gets. For everything but a `GET` it is one transaction, so an error undoes
  all of it, and a request with the same
  [`Idempotency-Key`](../api/limits.md#send-a-change-again) does nothing twice.
- An app can [work for a user](../api/oauth.md). `app.user` is then who that is, and otherwise it is empty. Vocator only
  runs your request when both may do it.
- For a [permission about items that belong to someone](permissions.md), add `.where(app.reach('hello.view', 'ownerId'))`
  to your query, as with `user.reach`. For an app without a user, this lets everything through. When you forget it, and the
  user may not see everyone's items, the request fails and changes nothing.
- When an answer has no such items, or you check each one yourself, set `reach` to `false`.
- To refuse something, throw an error with a `status` from 400 to 499, a `code` and a message in English.
  Any other error becomes `server-error`, and its message only goes to the log of the server.
- To send an email or ask another system something, give `afterwards` a function. It runs once the change is saved, and not
  after an error. The app waits for it. When it fails, that is only in the log of the server.
- `app` says which app it is. Write its name down when you change something, so people can see where it
  came from.

Your request is then in `/api/v1/openapi.json` of that Vocator. The example plugin
[hello](https://github.com/bastolen/vocator/tree/main/examples/hello) has one too.
