---
title: Work with segments
description: Read who is in a segment, make one with rules, and add people by hand.
sidebar:
  order: 5
---

With the permissions for **Segments**, an app can work with [segments](../use/segments.md).

## Read who is in a segment

`GET /segments` gives every segment, with its rules and how many people are in it. `GET /segments/{id}/contacts` gives
the people, 100 at a time, and since when they are in it. For that one, the app needs **View** for contacts too.

With `?show=added` or `?show=removed` you get whom someone or an app added or removed by hand.

## Add or remove someone

This is how a form for an open day puts people in a segment:

```bash
curl https://vocator.example.com/api/v1/segments/0199f1d8-41c7-7b90-8f2e-6a5d4c3b2e19/contacts \
  --header "Authorization: Bearer $VOCATOR_KEY" \
  --header "Content-Type: application/json" \
  --data '{
    "contacts": [
      { "id": "0199f1c2-7a30-7c1e-9d5b-3f2a6c8e4b10", "choice": "add" }
    ]
  }'
```

The `id` is in the answer when you [send contacts](contacts.md#send-contacts). It works right away, for 1 to 100 contacts at
once.

| Choice   | What it does                                          |
| -------- | ----------------------------------------------------- |
| `add`    | The contact is in the segment, whatever the rules say |
| `remove` | The contact is not in it, whatever the rules say      |
| `rules`  | The rules decide again, from the next update on       |

The answer has a `status` for each contact: `done`, or `refused` when the contact is not there. The page and the
timeline of the contact say that your app did it.

For this, an app only needs **Edit** for segments. So the key of a website does not have to give access to who is in
Vocator.

## Make a segment with rules

A segment has one group of rules. With `all`, someone has to fit every rule, and with `any` one of them is enough:

```json
{
  "name": "Ceramics in Utrecht",
  "rules": {
    "match": "all",
    "rules": [
      { "on": "contact:city", "is": "is", "value": "Utrecht" },
      { "on": "contact:favorite_course", "is": "any", "value": ["ceramics"] }
    ]
  }
}
```

- `GET /segment-subjects` gives what can be in `on`, and for each what can be in `is` and which options there are.
- A tag goes by its ID, which `GET /tags` gives.
- `"not": true` turns a rule or a group around.
- In the place of a rule, there can be a group with its own `match` and `rules`, up to five levels deep.

### Rules about emails

The rules `email:received`, `email:opened`, `email:clicked`, `email:not-opened` and `email:not-clicked` count in how
many emails it happened. The last two are for emails that someone received and did not open or click in. This one is for
people who received at least 2 of these emails in the last 90 days:

```json
{
  "on": "email:received",
  "is": "at-least",
  "value": 2,
  "where": {
    "email": {
      "is": "any",
      "value": ["0199f1c9-52d0-7a44-b1c7-0d9e8f7a6b51", "0199f1ca-0c3e-7f12-a2d8-1e0f9a8b7c62"]
    }
  },
  "when": { "is": "last", "value": 90 }
}
```

- `is` can be `at-least`, `at-most`, `exactly` or `never`. With `never`, there is no `value`.
- `where` says which emails count: their IDs, or `marketing` or `service` for every email of that kind. Without it,
  every email counts. `GET /segment-subjects` gives the choices in `details`.
- For `email:clicked`, `where` can also have a `link`: with `is` as `any` and a list of addresses, or with `is` as
  `contains` or `starts` and a text, such as `"link": { "is": "contains", "value": "/courses/ceramics" }`. An address is the same
  as in the email, so with the merge tags still in it.
- `when` says in which period. Without it, that is at any time. The choices are in `periods`.

For these rules, the app needs **View** for emails too.

### Rules about scores

`score:donor` is about the points of the [score](../use/segments.md#scores) with the API name `donor`, and `level:donor` about its
level. A level goes by its ID, which `GET /segment-subjects` gives:

```json
{
  "match": "all",
  "rules": [
    { "on": "score:engagement", "is": "more", "value": 100 },
    { "on": "level:donor", "is": "any", "value": ["0199f1cb-3b7d-7c55-9e10-2a4c6e8f0b13"] }
  ]
}
```

For these rules, the app needs **View** for scores too.

### Rules about website visits

`visit:page`, `visit:utm` and `visit:device` [count](../use/segments.md#website-visits) in the same way, and `visit:last` is a date.
So do the events `visit:bottom` with `page`, `visit:link` with `to`, `visit:download` with `file`, `visit:search` with
`words`, and `visit:event` with `name` and `value`:

```json
{
  "on": "visit:page",
  "is": "at-least",
  "value": 3,
  "where": { "page": { "is": "starts", "value": "/pricing" } },
  "when": { "is": "last", "value": 30 }
}
```

A `page`, and a UTM value such as `utm_source`, can have `any` with a list of whole values, or `starts` or `contains` with a text.

When a rule is not right, the answer is `segment-rules`, and `errors` says where, such as `rules.rules.1.value`.

New rules count from the next [update](../use/segments.md#when-people-come-in). Until then, `updatedAt` is
before `rulesChangedAt`, or `null` for a new segment.

## Segments with a sensitive field

Who is in a segment can give away what is in a sensitive field. So without the permission **See sensitive fields**,
a segment with a rule about one is `closed` for the app. It gets the name and the numbers, and not the rules or the people. It
cannot change such a segment either.

## Delete a segment

`DELETE /segments/{id}` puts a segment in the [bin](../use/bin.md#segments). People can restore it there for 30 days. For
the API it is gone right away.
