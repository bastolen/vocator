---
title: Send emails
description: Send an email to one person or to segments, and see what happened to it.
sidebar:
  order: 4
---

An app can send the [emails](../use/emails.md) that people wrote in Vocator, such as a confirmation after an order in your webshop. The
text stays in Vocator, so nobody has to change your code for another sentence.

| Permission                                                             | What for                                         |
| ---------------------------------------------------------------------- | ------------------------------------------------ |
| **Send to one person** for emails                                      | Emails to one contact, and what happened to them |
| **Send broadcasts** for emails, and **View** for segments and contacts | Emails to everyone in segments                   |

An app that you made earlier has neither of them. Switch them on in **Settings → API** when it needs them.

## Send an email to one person

You need the ID of the contact. You get it in the answer when you [send a contact](contacts.md#send-contacts), or with
[`POST /contacts/find`](contacts.md#find-a-contact). Then send a published email:

```bash
curl https://vocator.example.com/api/v1/emails/0199f200-1a2b-7c3d-8e4f-5a6b7c8d9e0f/send \
  --header "Authorization: Bearer $VOCATOR_KEY" \
  --header "Content-Type: application/json" \
  --header "Idempotency-Key: order-1042-confirmation" \
  --data '{
    "contactId": "0199f1c2-7a30-7c1e-9d5b-3f2a6c8e4b10",
    "data": { "order_number": "1042", "total": "€ 49.95" }
  }'
```

With the same [`Idempotency-Key`](limits.md#send-a-change-again), the same request again does not send a second email.

Choose **Service** as the [kind](../use/emails.md#marketing-or-service) of an email that people always have to get, such as a confirmation. The same rules
count as in Vocator: whoever unsubscribed gets no marketing emails, and someone on do not contact gets nothing.

### Extra data

`data` is what Vocator does not know about the contact, such as an order number. The email has to name it first, under
[Extra data](../use/emails.md#extra-data) in its details. `GET /emails/{id}` gives the names in `data`.

- Vocator shows a value as you send it. So send an amount or a date as people should read it.
- A value is always plain text. HTML and merge tags in it do nothing.
- A value can be the address of a link, such as a page with an invoice. Write the link in the email as
  `{{data:invoice_link|https://example.com/invoices}}`. Vocator
  [checks the address](../use/emails.md#a-website-for-each-contact), and uses the default one when it is not good.
- A name that you leave out is empty, and people read the words for [when it is empty](../use/emails.md#when-it-is-empty).
- A name that the email does not have is refused with `check-input`.
- Vocator only keeps the data until the email went out. The email itself stays, so **View email** in the timeline
  shows it.

### See what happened

The answer comes before the email went out. Its `id` is the one of the sent email, and `GET /sent-emails/{id}` says how it
went. An app only sees the emails that it sent itself.

| Status    | What it means                                                                                                                   |
| --------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `waiting` | It goes out in a moment, or Vocator [tries again](../install/commands.md#send-emails-that-wait) because it did not work for now |
| `sending` | It is on its way to the mail service                                                                                            |
| `sent`    | The mail service took it                                                                                                        |
| `held`    | This person may not get it, and `problem` says why                                                                              |
| `failed`  | It did not work, and `problem` says why                                                                                         |
| `unclear` | Nobody knows whether it went out, so Vocator does not send it again                                                             |

The other fields say when it arrived, bounced, was opened or clicked, and whether this person unsubscribed or marked it as spam.
Opens are only there when the email [follows them per person](../use/emails.md#opens). For what arrived and bounced, you
need a mail service that [tells Vocator](../use/connect-mail-service.md).

### In test mode

In [test mode](../use/email.md#test-mode), only allowed addresses get email. For the others the status is `held`, with the
`problem` `test-mode`. For a broadcast, `counts.heldByTestMode` says how many people that were. `GET /app` tells an app with `testMode`
whether it is on. An app cannot change it.

## Send a broadcast

`POST /broadcasts` sends a published email to everyone in one or more [segments](segments.md):

```bash
curl https://vocator.example.com/api/v1/broadcasts \
  --header "Authorization: Bearer $VOCATOR_KEY" \
  --header "Content-Type: application/json" \
  --header "Idempotency-Key: open-day-2027" \
  --data '{
    "emailId": "0199f200-1a2b-7c3d-8e4f-5a6b7c8d9e0f",
    "segments": ["0199f1d8-41c7-7b90-8f2e-6a5d4c3b2e19"],
    "startAt": "2027-01-15T09:00:00+01:00"
  }'
```

Without `startAt` it starts now. The command [`email:send`](../install/commands.md#send-emails-that-wait) starts and sends it, so it has to
run on a schedule on the server.

A broadcast of an app works as [one of a person](../use/emails.md#send-it-to-segments). It leaves out the same people, the frequency limit counts, and you
see it on the page of the email.

`GET /broadcasts/{id}` says how far it is, with the [totals](#totals). `POST` to `/broadcasts/{id}/pause`, `/continue` or `/stop` changes it.

Vocator [pauses it by itself](../use/emails.md#the-automatic-pause) when too many emails come back or are marked as spam. An
app cannot continue it then and gets `broadcast-reports`, because someone has to look at it first. Vocator sends an
email about it to whoever made the app, or to the user that the app acts for.

## Totals

`GET /emails/{id}` and `GET /broadcasts/{id}` have `totals`, with the same numbers as the tab
[**Results**](../use/emails.md#results). For an email, that is everything that went out, and for a broadcast only that one:

```json
"totals": {
  "sent": 80,
  "arrived": 78,
  "bounced": 1,
  "spam": 0,
  "unsubscribed": 1,
  "opened": 41,
  "clicked": null
}
```

A number that Vocator does not count is `null`, and not 0:

- `opened` and `clicked`, when the email does not follow them
- `arrived`, when no [mail service told it](../use/connect-mail-service.md)

`spam` is 0 when nobody told about it, also with a mail service that never tells. For a broadcast, `totals` is `null` after
someone deleted the email. You need the permission **View** for emails.

## Unsubscribe someone

This goes [with the contact](contacts.md#unsubscribe-someone), and needs the permission **Edit** for contacts.
