---
title: Email
description: Send emails to contacts, hold them back, or add a service that sends them.
sidebar:
  order: 6
---

## Send an email to a contact

`sendEmail` sends a published email right away, with the details of the contact:

```ts title="src/server.ts"
const { id, status } = await sendEmail({
  contactId,
  emailId,
  why: 'Order 1024',
  once: 'order-1024',
})
```

- `why` is in the timeline of the contact, next to the name of your plugin.
- With `once`, the same text never sends a second email. Use it when your code can run twice for one thing.
- Call it after your own transaction, because an email cannot be taken back.

| `status` | What it means |
| --- | --- |
| `sent` | The mail service took it |
| `waiting` | It did not work now. Vocator [tries again](../install/commands.md#send-emails-that-wait) for a day |
| `failed` | It did not work, and `problem` says why |
| `held` | A plugin held it back, or the contact unsubscribed or is on do not contact |
| `unclear` | Nobody knows whether it went out, so Vocator does not send it again |
| `sending` | With the same `once`, another request is busy with it |

## Hold an email back

`holdBackEmails` looks at every email to a contact right before it goes out, whoever sends it. Give a reason to stop it.
`source` is `user`, `broadcast`, or `plugin:` with an id:

```ts title="src/server.ts"
holdBackEmails(async (db, { contactId, emailId, name, version, source }) => {
  if (await isOnHoliday(db, contactId)) {
    return { text: 'Is on holiday', texts: { nl: 'Is op vakantie' } }
  }
})
```

The reason is in the timeline, with the name of your plugin. Vocator does not send that email later. After an error or
ten seconds, the email waits and Vocator tries again, so nothing goes out that you wanted to stop.

Vocator itself already stops marketing emails to people who
[unsubscribed](../use/emails.md#marketing-or-service), and every email to people on do not contact. The `kind` of the
email is `marketing` or `service`.

## Unsubscribe someone

When someone unsubscribes in another system, tell Vocator with `setContactable`:

```ts title="src/server.ts"
await db.transaction().execute((transaction) =>
  setContactable(transaction, contactId, 'unsubscribed', 'Asked for it in the webshop'),
)
```

Besides `unsubscribed`, it can be `subscribed`, `blocked` for no email at all, or `unblocked`. The timeline shows the
reason with the name of your plugin. Only use `subscribed` when the person asked for it.

## Do something after an email

```ts title="src/server.ts"
whenEmailSent(async ({ contactId, name, version }) => { … })
```

It runs after the mail service took the email. An error in it goes to the log, and changes nothing for the email.

## Do something after a click

```ts title="src/server.ts"
whenEmailClicked(async ({ contactId, emailId, link, at }) => { … })
```

It runs about ten seconds after a person clicked a link, when it is clear that it was not a program that
[checks links](../use/emails.md#clicks). `link` still has the merge tags in it, so it is the same for everyone. When
Vocator stops in those ten seconds, it does not run for that click.

## Add a service

A plugin can add a service to the page [Email](../use/email.md), next to those of Vocator. Vocator
makes the form, checks and encrypts the settings, and sends the test email. You only send:

```ts title="src/server.ts"
const plugin: ServerPlugin = ({ addMailProvider }) => {
  addMailProvider({
    title: 'Example Mail',
    description: 'With a key of Example Mail.',
    descriptions: { nl: 'Met een sleutel van Example Mail.' },
    settings: {
      key: {
        env: 'EXAMPLE_API_KEY',
        title: 'API key',
        titles: { nl: 'API-sleutel' },
        secret: true,
      },
    },
    async send({ key }, { from, to, replyTo, subject, html, text, attachments, headers }) {
      const response = await fetch('https://api.example.com/send', {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from, to, replyTo, subject, html, text, attachments, headers }),
      })
      if (response.status === 401) {
        throw Object.assign(new Error('Example Mail refuses the key'), { problem: 'key' })
      }
      if (!response.ok) throw new Error(`Example Mail answered ${response.status}`)
    },
  })
}
```

| Part | What it is for |
| --- | --- |
| `title` and `description` | What people see when they choose. `titles` and `descriptions` have other languages |
| `settings` | What to fill in. All of it is text, and all of it is needed |
| `env` | The name in `.env`, which starts with the id of your plugin. For `my-mail`, that is `MY_MAIL_` |
| `hint` and `hints` | A line under the field |
| `pattern` | What the text has to look like |
| `secret` | Encrypts it, and never sends it to a browser |
| `send` | Sends one email. When it throws an error, the email was not sent. `replyTo` is where answers go, and can be empty. Send the `headers` along when they are there, because the button to unsubscribe in an inbox needs them |

A `problem` on the error makes Vocator say what to do. It can be `offline`, `key`, `access`, `sender`,
`recipient`, `limit` or `refused`. Vocator does not show the message of the error.

After `offline` and `limit`, Vocator sends an email to a contact again later. When your service may have taken the email
but did not answer, add `maybeSent: true` to the error too. Vocator then never sends it twice.

:::caution
These emails have links to sign in with. Turn off the tracking of clicks, only send over `https://`,
and never put an email or a key in a log.
:::

- A plugin adds one service. It cannot replace or change one of Vocator.
- An administrator still has to choose it, so nothing changes when they add your plugin.
- For the settings in `.env`, Docker Compose has to pass on their names. Tell people to add them to a
  file `compose.override.yaml`.
- The [commands on the server](../install/commands.md) do not start plugins. They show a link in place
  of sending it.
