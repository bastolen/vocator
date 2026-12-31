---
title: Build your own form
description: Show a form of Vocator in your own code, and send what people fill in.
sidebar:
  order: 6
---

With the API you can build the whole frontend of a [form](../use/forms.md) yourself, for example in an app or on a website with its own
design. People still make the form in Vocator. Your code gets the published form, shows it, and sends the entry back.

You do not need this to put a form on a website. A script or an iframe is less work. See
[place a form](../use/forms.md#place-a-form-on-your-website).

:::caution
Send these requests from your own server, and never from the browser of a visitor. Everyone can read the key there.
:::

## 1. Make an app

[Make an app](start.md) with these permissions:

| Permission                                | For                                                |
| ----------------------------------------- | -------------------------------------------------- |
| **View** for forms                        | Getting the form                                   |
| **Send through the API** for form entries | Sending entries. It does not let the app read them |

## 2. Get the form

`GET /forms` lists the published forms. `GET /forms/{id}` gives one with everything that you need to show it:

```bash
curl https://vocator.example.com/api/v1/forms/0199f206-3c10-7a4e-8b2d-5e6f7a8b9c0d \
  --header "Authorization: Bearer $VOCATOR_KEY"
```

```json
{
  "id": "0199f206-3c10-7a4e-8b2d-5e6f7a8b9c0d",
  "name": "Brochure",
  "publishedAt": "2027-01-14T09:30:00.000Z",
  "language": "en",
  "steps": [
    {
      "blocks": [
        {
          "type": "email",
          "name": "email",
          "title": "Your email address",
          "answer": "text",
          "required": true
        },
        {
          "type": "radio",
          "name": "course",
          "title": "Which course?",
          "answer": "text",
          "required": false,
          "options": [
            { "label": "Pottery", "value": "pottery" },
            { "label": "Painting", "value": "painting" }
          ]
        },
        {
          "type": "text",
          "name": "level",
          "title": "Have you done this before?",
          "answer": "text",
          "required": true,
          "maxLength": 500,
          "showIf": {
            "match": "all",
            "rules": [{ "name": "course", "kind": "choice", "is": "any", "value": ["pottery"] }]
          }
        }
      ]
    }
  ],
  "texts": { "submit": "Send", "required": "Fill in this question." },
  "after": { "type": "message", "text": "Thank you. We received your answers.", "link": null }
}
```

- **Steps:** a form without steps has one. The texts for the buttons are in `texts`.
- **Layout:** between the questions there can be blocks of the type `heading`, `paragraph`, `image`, `columns` and `group`. The last two have blocks of their own.
- **Conditions:** show a step or block with `showIf` only when the answers fit. A question that is not shown does not have to be filled in, and an answer to it does not count.
- **Changes:** someone can publish the form again, so do not keep it for long. The `name` of a question stays the same.

## 3. Send the entry

```bash
curl https://vocator.example.com/api/v1/forms/0199f206-3c10-7a4e-8b2d-5e6f7a8b9c0d/entries \
  --header "Authorization: Bearer $VOCATOR_KEY" \
  --header "Content-Type: application/json" \
  --header "Idempotency-Key: 5f0c7a52-9d0e-4b8e-8a53-0f6f1c9d2e71" \
  --data '{
    "answers": { "email": "eva@example.com", "course": "painting" },
    "address": "203.0.113.7",
    "page": "https://www.example.com/courses?utm_source=newsletter"
  }'
```

| Field     | What it is                                                                                                                                                                                                                                 |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `answers` | The answers by the `name` of the question. `answer` in the form says what to send: a text, a number, `true` or `false`, or a list of texts. Send the `value` of an option, a date as `2027-01-31`, and a country as its code, such as `NL` |
| `address` | The IP address of the visitor. Without it, the entry gets the one of your server                                                                                                                                                           |
| `page`    | The page with the form. Vocator keeps the address and its UTM tags, and nothing else behind the `?`                                                                                                                                        |

The same happens as with a form that Vocator shows. The answers are checked, the contact is added or updated, and the actions
of the form run. The entry and the timeline of the contact name your app.

Only send `true` for a `consent` when the visitor ticked that box. One [for marketing emails](../use/forms.md#consent) subscribes people
who unsubscribed again.

The answer has the `id` of the entry, `contactId` with the Vocator ID of the contact, and `after` with the message to show or
the page to go to. You also get `contactId` when the app may not see contacts. It then says who it is, but the app cannot
open that contact. It is `null` when something went wrong, and Vocator tries again later.

With an [`Idempotency-Key`](limits.md#send-a-change-again), sending the same request again within 24 hours makes no second entry.
Without one, every request makes a new entry.

### Keep the same contact

Without an email address or external ID, every entry adds an [anonymous contact](../use/contacts.md#anonymous-contacts). To let
the next entry go to the same one, give the form a hidden field for the [Vocator ID](../use/forms.md#send-the-vocator-id-along),
keep the `contactId` that you got, and send it along:

```json
{ "answers": { "contact": "0199f1c2-7a30-7c1e-9d5b-3f2a6c8e4b10", "course": "pottery" } }
```

- **Ask permission** before you keep the ID in a cookie. Vocator does not do that for you.
- **Keep it safe.** Whoever has the ID can change that contact with the form. Keep it in your session on the server, or in a
  cookie that is signed and that scripts cannot read (`HttpOnly`).
- **Take over the newest one.** When an anonymous contact becomes part of another one, you get another `contactId`. The old
  one still works.

### When an answer is not right

You get status 422, and nothing is saved. Each error names its question, with the message that people wrote in the form:

```json
{
  "code": "check-input",
  "errors": [
    { "field": "answers.email", "message": "Fill in an email address, such as name@example.com." }
  ]
}
```

Some messages are for you and not for visitors. They are in English, such as when a question does not exist.

### Spam and limits

Vocator does no spam checks on these entries, because it does not see the visitor. Protect your own page against spam.

Sending entries does not count for the [limit](limits.md) of the app, so a busy form loses nothing. Getting the form does count.

## Read entries

`GET /forms/{id}/entries` gives what people sent, with the oldest first. Use `since` to only get the newer ones. Suspected spam is not in
it, unless you add `spam=true`.

This needs the permission **View** for form entries. The app then also gets the IP addresses of visitors, so only give it
to an app that needs them. Answers for sensitive contact fields are left out, and `hiddenAnswers` names them, unless the app may see
sensitive fields.

`contactId` is always there, also when the app may not see that contact. Suspected spam has none,
and some entries from before Vocator gave every entry a contact have none either.
