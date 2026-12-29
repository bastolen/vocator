---
title: Parts of other pages
description: Add a part to Your account, to Users or to an email.
sidebar:
  order: 7
---

A plugin can add a part below what Vocator shows on these pages:

| Place             | Where it is                            | What the part gets                    |
| ----------------- | -------------------------------------- | ------------------------------------- |
| `account.section` | Below the last section of Your account | Nothing                               |
| `users.section`   | Below the list of users                | Nothing                               |
| `email.section`   | Below the editor of an email           | `email`, with its `id` and its `name` |

In every part, `useUser()` says who is signed in. The part of an email only shows for people who may change the email.

There are places too on the pages of [contacts](contacts.md), on the [dashboard](dashboard.md) and for
[placing a form](form-questions.md#a-way-to-place-a-form). Login, Security, Roles and IP addresses have none. So a plugin
cannot look like the place where someone types a password or gives access.

## Add a part

List it under `parts` in `package.json`. The settings are the same as for [contacts](contacts.md#add-a-part):

```json title="package.json"
"parts": [
  {
    "place": "email.section",
    "key": "translate",
    "title": "Translations",
    "titles": { "nl": "Vertalingen" },
    "permission": "translate"
  }
]
```

Then export what it shows from `screen.tsx`, by its key:

```tsx title="src/screen.tsx"
import type { OpenEmail, Parts } from '@vocator/plugin-kit/screen';

export const parts: Parts = { translate: { Part: Translations } };

function Translations({ email }: { email: OpenEmail }) {
  return <p>The translations of {email.name}.</p>;
}
```

Vocator shows the title above it. When something goes wrong in a part, only that part shows a message.
The [example plugin](https://github.com/bastolen/vocator/tree/main/examples/hello) has a part in all three places.
