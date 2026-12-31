---
title: Work with contacts
description: Send contacts to Vocator, and keep another system up to date.
sidebar:
  order: 2
---

An app with permissions for **Contacts** can work with contacts, their tags, notes and timeline. This page
explains the most common ways. Every request has its own page in the menu, with all fields and an example.

## Send contacts

You do not have to know who is in Vocator already. Send what you know, for 1 to 100 contacts at once:

```bash
curl https://vocator.example.com/api/v1/contacts \
  --header "Authorization: Bearer $VOCATOR_KEY" \
  --header "Content-Type: application/json" \
  --data '{
    "contacts": [
      {
        "externalId": "10442",
        "email": "eva@example.com",
        "firstName": "Eva",
        "addTags": ["Newsletter"],
        "fields": { "favorite_course": "Ceramics" }
      }
    ]
  }'
```

Vocator looks who it is in the same way as an [import](../use/import.md): first with the external ID, then with
unique fields, the email address and the [duplicate rules](../use/duplicates.md). When you know the ID in Vocator, send
it as `id`, and nothing else decides.

- What you leave out stays as it is. `null` or an empty text clears a value.
- A new contact needs an email address or an external ID.
- A tag that does not exist yet is made. `removeTags` takes tags away.
- `fields` has [contact fields](../use/contact-fields.md) by their name. For a choice, send the value of the option.

The answer has a result for each contact, in the same order:

```json
{
  "results": [
    {
      "status": "added",
      "id": "0199f1c2-7a30-7c1e-9d5b-3f2a6c8e4b10",
      "possibleDuplicates": []
    }
  ]
}
```

| Status    | What it means                                                                                                              |
| --------- | -------------------------------------------------------------------------------------------------------------------------- |
| `added`   | There is a new contact                                                                                                     |
| `updated` | This contact was there already, and has the details that you sent                                                          |
| `refused` | Nothing changed. `problem` is one of the [codes](errors.mdx#all-codes), `field` says where it is, and `detail` explains it |

One mistake does not stop the others, so the answer has status 200 also when a contact is refused. Look at each result.
`possibleDuplicates` are contacts who may be the same person. People decide about them in Vocator.

To change one contact when you have its ID, there is also `PATCH /contacts/{id}`. That one can change the owner too.

## Unsubscribe someone

Someone who [unsubscribed](../use/contacts.md#unsubscribed) gets no marketing emails any more. When people can also do that in another system, send
`"unsubscribed": true` with the contact, and why in `unsubscribedReason`. The timeline then shows it with the name of
the app.

`POST /contacts` only takes `true`. So a list that another system sends every night never subscribes someone again
who unsubscribed in Vocator. When a person asks for the emails again, use `PATCH /contacts/{id}` with
`"unsubscribed": false` and a reason.

A contact has `unsubscribedAt` with the reason, `blockedAt` for do not contact, and `bouncedAt` for an
[address that does not work](../use/contacts.md#addresses-that-do-not-work). An app cannot change the last two.

## Only add, without reading

A form on a website only has to send contacts. Give such an app the permission **Edit** for contacts and not
**View**. It then only gets the result and the ID back, so someone who steals the key cannot read who is in Vocator.

They can still change contacts with it, so keep the key on the server.

## Anonymous contacts

`anonymous` says whether a contact has no email address and no external ID. Those come from [forms](forms.md#keep-the-same-contact)
and [website tracking](../use/website-tracking.md). `GET /contacts` leaves them out, unless you add `anonymous=true`. With an
email address or external ID, `PATCH /contacts/{id}` makes one a normal contact.

## Scores

With the permission **View** for scores, every contact in an answer has its [scores](../use/scores.md) and the level of each, by the
API name of the score:

```json
{
  "scores": { "donor": 52, "engagement": 0 },
  "scoreLevels": { "donor": "High", "engagement": "Low" }
}
```

Apps that you already have do not get this permission by themselves. To change scores, an app needs it next to **Edit** for
contacts.

To add points, send them to `POST /contacts/{id}/points`. A number below zero takes points away:

```bash
curl https://vocator.example.com/api/v1/contacts/0199f1c2-7a30-7c1e-9d5b-3f2a6c8e4b10/points \
  --header "Authorization: Bearer $VOCATOR_KEY" \
  --header "Content-Type: application/json" \
  --header "Idempotency-Key: donation-7001" \
  --data '{ "points": { "donor": 25, "engagement": -5 }, "reason": "Donation 7001" }'
```

The answer has the new scores. When two systems send points at the same moment, both count. With an
[`Idempotency-Key`](limits.md#send-a-change-again), the same request sent twice counts once.

To set a score instead, send `scores` with `PATCH /contacts/{id}` or `POST /contacts`:

```json
{ "scores": { "donor": 20 } }
```

- A score that you leave out stays as it is.
- A score that does not exist is refused with `no-score`, and `errors` or `field` says which one.
- The timeline has each change, with the name of the app and the reason.
- Another score is no change of the contact, so `changedAt` stays the same and `changedSince` does not find it.
- An anonymous contact has no scores. Changing one is refused with `contact-anonymous`.
- Someone who is [left out of scores](../use/scores.md#leave-someone-out-of-scores) has empty `scores`. What you send for them
  does nothing, and that is no error.

An app cannot make or change the scores themselves and their levels.

## Find a contact

`POST /contacts/find` finds someone by `id`, `externalId` or `email`. It is a `POST` that changes nothing, so an email
address is never in an address that servers write down.

The answer is a list, because several contacts can share an email address or an external ID.

## Keep your system up to date

`GET /contacts` gives all contacts, 100 at a time. The one that changed the longest ago comes first. The answer has the
address of the next page in `next`, and `null` on the last one:

```js
let next = 'https://vocator.example.com/api/v1/contacts?changedSince=2027-01-14T09:30:00Z';
while (next) {
  const response = await fetch(next, {
    headers: { Authorization: `Bearer ${process.env.VOCATOR_KEY}` },
  });
  const page = await response.json();
  for (const contact of page.data) await save(contact);
  next = page.next;
}
```

With `changedSince` you only get who was added or changed since then. Remember when you started, and use that time the
next time.

- Take a time of 10 minutes earlier. A large import that is still busy can otherwise fall just outside it. You then get
  some contacts twice, so save them by their `id`.
- Sending the same details again is not a change. So two systems do not keep updating each other.
- A contact who was deleted is not in the list any more. `GET /contacts/{id}` then gives `no-contact`.
- When two contacts are merged, one ID stays. The old one leads to that contact, which has the other `id`.

## Notes and timeline

An app can write notes, with its own name under them. It can change and delete only its own.

In the [timeline](../use/contacts.md#timeline-and-notes) people see which app added or changed a contact, with what it was and
what it became. An app that may see contacts can read the timeline too. Segments are only in it when the app may
see segments, and scores only when it may see scores. Website visits are not in it, because they have a request of their own.

## Website visits

`GET /contacts/{id}/visits` gives the [visits](../use/website-tracking.md#follow-visitors) of a contact to your websites and
landing pages. Each one has its pages and events with their times, where the person came from, and the device. The newest
visit comes first.

The app needs the permission **See website visits through the API** for this, next to **View** for contacts. Apps that you
already have do not get it by themselves. An app can only read visits. Your website adds them with
[its script](../use/website-tracking.md#set-it-up), and a plugin [on the server](../plugins/visits.md).

A visit has at most the first 50 pages and the first 50 events. `pageCount` and `eventCount` say how many there are in
total. IP addresses are never in the answer.

## Sensitive fields

Without the permission **See sensitive fields**, an app gets the names of those [fields](../use/contact-fields.md) in
`hiddenFields`, but never a value. It cannot fill them in either: that contact is refused with `not-allowed`.
