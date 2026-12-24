---
title: Email
description: Add a service that Vocator can send its emails with.
sidebar:
  order: 6
---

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
    async send({ key }, { from, to, subject, html, text, attachments }) {
      const response = await fetch('https://api.example.com/send', {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from, to, subject, html, text, attachments }),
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
| `send` | Sends one email. When it throws an error, the email was not sent |

A `problem` on the error makes Vocator say what to do. It can be `offline`, `key`, `access`, `sender`,
`recipient`, `limit` or `refused`. Vocator does not show the message of the error.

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
