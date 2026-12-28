---
title: Limits and trying again
description: How much an app can ask, and how to send a change again without doing it twice.
sidebar:
  order: 10
---

## Requests per minute

An app can send 6,000 requests each minute, unless someone chose another number for it. The count
starts again with every minute on the clock. Above it, the answer is `too-many-requests`, with
in the header `Retry-After` how many seconds to wait.

100 contacts in one request count as one request.

Refused requests count too, so wait instead of trying again right away.

## Wrong keys

After 20 wrong keys or tokens within 5 minutes, an IP address has to wait 15 minutes. That is also for right keys
from the same address. Addresses in a private network do not have this limit.

## Size

A request can be 1 MB at most.

## Send a change again

When the connection breaks, you do not know whether a change arrived. Send the header
`Idempotency-Key` with every change, with a code that you make up for it, such as a UUID:

```bash
--header "Idempotency-Key: 5f0c7a52-9d0e-4b8e-8a53-0f6f1c9d2e71"
```

Did the answer not come? Send the same request with the same code. When Vocator already did it, you get
the first answer again, with the header `Idempotency-Replayed: true`, and nothing happens twice.

- Vocator remembers a code for 24 hours, for each app and each user that it works for.
- A code is for one request. With other content, the answer is `idempotency-key-used`.
- After an error nothing changed, and you can use the same code again.
- A `GET` changes nothing, so it does not need one. Neither does `POST /contacts/find`.
