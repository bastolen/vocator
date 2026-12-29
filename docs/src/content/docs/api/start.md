---
title: Start with the API
description: Let another system work with the data in Vocator.
sidebar:
  order: 1
---

With the API, your webshop, bookkeeping or own script can work with Vocator. Everything that connects
is an **app**, with its own permissions. It has a key, or it uses [OAuth](oauth.md).

## 1. Make an app

In Vocator, go to **Settings → API** and choose **New app**. Give it a name and only the permissions it
needs. [More about apps](../use/apps.md).

You see the key once. It starts with `voc_`. Keep it where the other system keeps its passwords, and
never in the code of a website or an app on a phone, because everyone can read it there.

## 2. Send a request

The address is the one of your Vocator with `/api/v1` behind it. Send the key in the header
`Authorization`:

```bash
curl https://vocator.example.com/api/v1/app \
  --header "Authorization: Bearer $VOCATOR_KEY"
```

```js
const response = await fetch('https://vocator.example.com/api/v1/app', {
  headers: { Authorization: `Bearer ${process.env.VOCATOR_KEY}` },
});
const app = await response.json();
```

The answer is the app that the key belongs to, and what it may do:

```json
{
  "id": "0199f1c2-7a30-7c1e-9d5b-3f2a6c8e4b10",
  "name": "Webshop",
  "permissions": ["contacts.view", "contacts.edit"],
  "perMinute": 6000,
  "expiresAt": null,
  "user": null
}
```

When something is not right, the answer says what. See [errors](errors.mdx).

Next, [send your first contacts](contacts.md).

## What an app can work with

| Part                                                                                                        | An app can                                                  |
| ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| [Contacts](contacts.md), with their notes and tags                                                          | Read, send, change and delete them                          |
| [Contact fields](fields.md) and their groups                                                                | Read, add, change and delete them                           |
| [Segments](segments.md)                                                                                     | Read, add, change and delete them, and choose people        |
| [Duplicate rules](duplicate-rules.md)                                                                       | Read, add, change and delete them                           |
| [Forms](forms.md) and their entries                                                                         | Read them, and send entries                                 |
| [Emails](emails.md) to contacts                                                                             | Send them to one contact or to segments                     |
| [Campaigns](campaigns.md)                                                                                   | Read, start, pause and continue them                        |
| [Users](users.md)                                                                                           | Read, invite, change and delete them, except administrators |
| [The content of emails, patterns, themes, landing pages, imports, roles and the activity log](read-only.md) | Read them                                                   |

An app cannot make other apps, or change how people sign in, the roles, the IP addresses, the email settings and
the plugins. So whoever steals a key cannot take over Vocator with it. A [plugin](../plugins/api.md) can add more requests.

## Good to know

- Every request and answer is JSON, and times are in UTC, such as `2027-01-14T09:30:00.000Z`.
- The API only works with https. Only a Vocator with an `http` address, such as during development,
  also takes requests without it from the same computer or a private network.
- A list has at most 100 items. `next` is the address of the next page, or `null` on the last one.
- An app with a key sees the contacts of every owner, when it may see contacts. One that
  [works for a user](oauth.md#what-the-app-can-do) sees only what that person sees.
- The API does not work from the code of a website, because browsers do not let that code read the
  answers. Send requests from a server.
- Answers can get more fields later, so ignore the ones you do not know. A field that is there does not
  change or go away within `v1`.

## Description for tools

`GET /api/v1/openapi.json` gives every request as OpenAPI 3.1, also those of the plugins and with the contact
fields of your Vocator. Tools such as Postman can read it, and others make code from it. It needs a key too.
