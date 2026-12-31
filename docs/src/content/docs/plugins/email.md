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
});
```

- `why` is in the timeline of the contact, next to the name of your plugin.
- With `once`, the same text never sends a second email. Use it when your code can run twice for one thing.
- Call it after your own transaction, because an email cannot be taken back.

| `status`  | What it means                                                                                                |
| --------- | ------------------------------------------------------------------------------------------------------------ |
| `sent`    | The mail service took it                                                                                     |
| `waiting` | It did not work now. Vocator [tries again](../install/commands.md#send-emails-that-wait) for a day           |
| `failed`  | It did not work, and `problem` says why                                                                      |
| `held`    | A plugin or [test mode](make.md#test-mode) held it back, or the contact unsubscribed or is on do not contact |
| `unclear` | Nobody knows whether it went out, so Vocator does not send it again                                          |
| `sending` | With the same `once`, another request is busy with it                                                        |

## Hold an email back

`holdBackEmails` looks at every email to a contact right before it goes out, whoever sends it. Give a reason to stop it.
`source` is `user`, `broadcast`, `app` for one that [an app](../api/emails.md) sends, `form`, `campaign`, or `plugin:` with an id:

```ts title="src/server.ts"
holdBackEmails(async (db, { contactId, emailId, name, version, source }) => {
  if (await isOnHoliday(db, contactId)) {
    return { text: 'Is on holiday', texts: { nl: 'Is op vakantie' } };
  }
});
```

The reason is in the timeline, with the name of your plugin. Vocator does not send that email later. After an error or
ten seconds, the email waits and Vocator tries again, so nothing goes out that you wanted to stop.

Vocator itself already stops marketing emails to people who
[unsubscribed](../use/emails.md#marketing-or-service), and every email to people on do not contact or with an
[address that does not work](../use/contacts.md#addresses-that-do-not-work). The `kind` of the email is `marketing` or
`service`.

## Warn before an email is published

`addEmailWarning` looks at an email when someone wants to [publish](../use/emails.md#publish-a-version) it. Give a
warning, or nothing:

```ts title="src/server.ts"
addEmailWarning('sale', ({ subject }) => {
  if (subject.includes('SALE')) {
    return {
      text: 'Many inboxes see SALE in capitals as spam.',
      texts: { nl: 'Veel inboxen zien SALE in hoofdletters als spam.' },
      at: 'subject',
    };
  }
});
```

- It gets the `id`, `name`, `kind`, `subject`, `html` and `text` of the email. A merge tag is in it as `{{contact:first_name|friend}}`.
- People see the warning with the name of your plugin, next to those of Vocator. They can always publish the email anyway.
- `at` is where the link in the warning goes: `subject` or `preview`. Without it, that is the editor.
- The key says which warning someone saw. Use one key for each thing that you look for.
- An error, or no answer within five seconds, is no warning.

## Unsubscribe someone

When someone unsubscribes in another system, tell Vocator with `setContactable`:

```ts title="src/server.ts"
await db
  .transaction()
  .execute((transaction) =>
    setContactable(transaction, contactId, 'unsubscribed', 'Asked for it in the webshop'),
  );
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

When someone [fixed the link](#fix-a-link) before the click, `opened` is the address that it went to. `link` is always the
one in the email.

`opened` is also there when the link starts with a merge tag, for [another website for each
contact](../use/emails.md#a-website-for-each-contact). It is then the address that this person went to, without UTM tags.
For a sensitive field, it is left out.

## Fix a link

```ts title="src/server.ts"
const { fixed, inPattern } = await fixEmailLink({
  emailId,
  link: 'https://example.com/old',
  address: 'https://example.com/new',
  userId: request.user.id,
});
```

It does the same as [**Fix link**](../use/emails.md#fix-a-link) in the results, for every place with that address in what
was sent, and in the live email. A draft with other changes only gets the new address with `draft: true`. `link` is the
address that it opens now. `fixed` says how many places changed, and `inPattern` how many stayed
the same because they are in a synced pattern. To undo it, call it with the two addresses the other way around.

The activity log says who did it: the colleague of `userId`, or your plugin without one. Call it after your transaction.
It throws an error for an address that is wrong, or with a merge tag that is not in the email.

## Do something after a bounce

```ts title="src/server.ts"
whenEmailBounced(async ({ contactId, emailId, bounce }) => { … })
```

It runs after an email did not arrive, or after someone marked it as spam. `bounce` is then empty. Otherwise it has a
`reason`, whether it is `permanent`, and the `answer` of the other server.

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
      });
      if (response.status === 401) {
        throw Object.assign(new Error('Example Mail refuses the key'), { problem: 'key' });
      }
      if (!response.ok) throw new Error(`Example Mail answered ${response.status}`);
    },
  });
};
```

| Part                      | What it is for                                                                                                                                                                                                            |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `title` and `description` | What people see when they choose. `titles` and `descriptions` have other languages                                                                                                                                        |
| `settings`                | What to fill in. All of it is text, and all of it is needed                                                                                                                                                               |
| `env`                     | The name in `.env`, which starts with the id of your plugin. For `my-mail`, that is `MY_MAIL_`                                                                                                                            |
| `hint` and `hints`        | A line under the field                                                                                                                                                                                                    |
| `pattern`                 | What the text has to look like                                                                                                                                                                                            |
| `secret`                  | Encrypts it, and never sends it to a browser                                                                                                                                                                              |
| `send`                    | Sends one email. When it throws an error, the email was not sent. `replyTo` is where answers go, and can be empty. Send the `headers` along when they are there, because the button to unsubscribe in an inbox needs them |

A `problem` on the error makes Vocator say what to do. It can be `offline`, `key`, `access`, `sender`,
`recipient`, `limit` or `refused`. Vocator does not show the message of the error.

After `offline` and `limit`, Vocator sends an email to a contact again later. When your service may have taken the email
but did not answer, add `maybeSent: true` to the error too. Vocator then never sends it twice.

:::caution
These emails have links to sign in with. Turn off the tracking of clicks, only send over `https://`,
and never put an email or a key in a log.
:::

### Tell what came back

When your service can tell later what happened to an email, add `reports`. Vocator then makes an address for it, and does
the rest: it [stops sending](../use/contacts.md#addresses-that-do-not-work) to addresses that do not work, and
pauses broadcasts.

```ts title="src/server.ts"
addMailProvider({
  // …
  async send({ key }, mail) {
    // …
    return { id: answer.messageId };
  },
  reports: {
    steps: ['Open Webhooks at Example Mail and add the address below.'],
    async read({ key }, { headers, body }) {
      if (!isSigned(headers, body, key)) throw new Error('The signature is not right');
      return JSON.parse(body).map((event) => ({
        id: event.messageId,
        kind: 'bounced',
        reason: 'no-mailbox',
        permanent: true,
        answer: event.text,
      }));
    },
  },
});
```

| Part        | What it is for                                                                                                     |
| ----------- | ------------------------------------------------------------------------------------------------------------------ |
| `id`        | What `send` gives back. Every report has the same one. `mail.id` is the one of Vocator, if your service takes it   |
| `steps`     | What someone has to do at the service. Vocator shows the address below it                                          |
| `turnOn`    | Tells the service the address by itself. People then get a button in place of the steps                            |
| `read`      | Turns what came in into reports. Everyone can send something, so check it, and throw an error when it is not right |
| `kind`      | `arrived`, `bounced`, `spam`, or `unsubscribed` when someone did that at the service                               |
| `reason`    | Why it bounced: `no-mailbox`, `no-domain`, `full`, `suppressed`, `content`, `too-large`, `refused` or `unknown`    |
| `permanent` | Whether nothing will ever arrive there. Vocator then stops sending to the address at once                          |
| `answer`    | The words of the other server, for the timeline                                                                    |

The same report may come in more than once. When `send` already hears that the address is wrong, add `bounce` to the
error, with the same `reason`, `permanent` and `answer`.

### Check the domain

Add `checkDomain` when your service can tell whether SPF and DKIM are right for a domain. The
[domain check](../use/email.md#domain-check) then shows what it says, with the records to add:

```ts title="src/server.ts"
addMailProvider({
  // …
  async checkDomain({ key }, { domain }, { findTxt }) {
    const { spf, dkim } = await askExampleMail(key, domain);
    const record = { type: 'TXT', name: dkim.name, value: dkim.value } as const;
    return {
      spf: spf.valid ? { state: 'good' } : { state: 'wrong', why: 'missing' },
      dkim: dkim.valid ? { state: 'good' } : { state: 'wrong', why: 'missing', records: [record] },
    };
  },
});
```

| Part      | What it is for                                                                                    |
| --------- | ------------------------------------------------------------------------------------------------- |
| `state`   | `good`, `advice` when it can be stronger, `wrong`, or `unknown` when your service does not say it |
| `why`     | The reason, which Vocator shows in the language of the reader. The type `DomainWhy` lists them    |
| `records` | What to add to the DNS, with the whole name                                                       |
| `findTxt` | Finds the TXT records with a name, for what your service does not tell                            |

Throw an error with a `problem`, as in `send`, when the service does not answer. Without `checkDomain`, Vocator looks in the
DNS itself, and asks people for the name of the DKIM record. It always looks up DMARC itself.

- A plugin adds one service. It cannot replace or change one of Vocator.
- An administrator still has to choose it, so nothing changes when they add your plugin.
- Docker Compose passes on every setting in `.env`, so people can put yours there too.
- The [commands on the server](../install/commands.md) do not start plugins. They show a link in place
  of sending it.
