---
title: Start campaigns
description: Start a campaign of Vocator from another system, with its data, and read what came of it.
sidebar:
  order: 7
---

Another system can start a [campaign](../use/campaigns.md) for a contact, such as a shop after an order. The emails and the steps can
use the data that it sends. People make the campaign in Vocator.

## 1. Make the campaign

Make a campaign that starts with **Another system starts it**. Select the start to see the address, and an example to copy.

## 2. Make an app

[Make an app](start.md) with these permissions. An app that you already have does not get them by itself:

| Permission                              | For                                                                    |
| --------------------------------------- | ---------------------------------------------------------------------- |
| **Start through the API** for campaigns | Starting campaigns                                                     |
| **Edit** for contacts                   | Adding or updating the contact                                         |
| **View** for campaigns                  | Only to read campaigns and their results                               |
| **Run** for campaigns                   | Only to pause and continue campaigns, and to end the runs of a contact |

## 3. Start it for a contact

```bash
curl https://vocator.example.com/api/v1/campaigns/0199f1e0-5b1e-7a42-9c6d-2e8f4a7b1c30/runs \
  --header "Authorization: Bearer $VOCATOR_KEY" \
  --header "Content-Type: application/json" \
  --header "Idempotency-Key: order-7001" \
  --data '{
    "contact": { "email": "eva@example.com", "firstName": "Eva" },
    "data": {
      "order": { "number": "7001", "total": 49.95, "date": "2027-03-04" },
      "products": [{ "name": "Clay, 10 kg" }, { "name": "Glaze" }]
    }
  }'
```

`contact` works the same as when you [save contacts](contacts.md): Vocator looks who it is, and adds or updates the contact. `data`
is free, and you can leave it out.

```json
{
  "contact": "0199f1c2-8a0d-7b3e-9f41-5c6d7e8f9a0b",
  "status": "started",
  "run": "0199f1e2-7d35-7c18-a0f4-3b9d5e6c2a81"
}
```

| `status`   | What happened                                                                                        |
| ---------- | ---------------------------------------------------------------------------------------------------- |
| `started`  | A run started. The first step happens when the command [`campaign:run`](../install/commands.md) runs |
| `kept`     | The campaign is paused. The run starts when someone continues it, unless they choose to skip those   |
| `before`   | This contact went through the campaign already, and it does not allow that again                     |
| `busy`     | This contact is still in it, and it does not allow several runs at once                              |
| `not-live` | The campaign is not live                                                                             |

The contact is saved in all of these cases. With an [`Idempotency-Key`](limits.md#send-a-change-again), sending the same request again
within 24 hours starts no second run.

You can also start a campaign that begins with a form, a segment or a plugin. That is the same as
[adding someone by hand](../use/campaigns.md#add-people-by-hand), so leave `data` out.

### The data

Vocator learns from each request which values there are, also before the campaign is live. So send a first request while someone
makes the steps. A dot goes one level deeper, and a number takes one item of a list:

| Merge tag                   | In the example |
| --------------------------- | -------------- |
| `{{event:order.number}}`    | 7001           |
| `{{event:products.1.name}}` | Clay, 10 kg    |
| `{{event:products.count}}`  | 2              |

- **Types:** Vocator sees by itself whether a value is a text, a number, a date or yes or no. Send a date as `2027-03-04`, and a
  moment as `2027-03-04T09:30:00Z`. In Vocator, someone can choose another type.
- **Another type than expected:** a request is never refused because of its data. The value then counts as missing.
- **Names:** spaces and other special characters in a name become `_`.
- **Limits:** Vocator reads the first 300 values, 20 items of each list, 8 levels and 10,000 characters of a text.

## Read campaigns and results

`GET /campaigns` lists all campaigns and says which are live. `GET /campaigns/{id}/results` gives the results of the version that is
live: how many runs did each step, which paths they took, and what came of the emails. Use `version` for an older one, and `days` for
the runs of the last 7 or 30 days.

## See what is planned for a contact

`GET /contacts/{id}/planned` gives the next step of a contact in each campaign, with the soonest first. A service desk can use it
to show which email someone gets next. The app needs **View** for contacts and **View** for campaigns. With **View** for emails, it
also gets the broadcasts that this contact gets if nothing changes.

```json
{
  "data": [
    {
      "type": "campaign",
      "run": "0199f1e2-7d35-7c18-a0f4-3b9d5e6c2a81",
      "campaign": { "id": "0199f1e0-5b1e-7a42-9c6d-2e8f4a7b1c30", "name": "After an order" },
      "broadcast": null,
      "status": "planned",
      "paused": false,
      "failingSince": null,
      "at": "2027-01-16T14:30:00.000Z",
      "step": {
        "id": "review",
        "type": "email",
        "name": null,
        "email": { "id": "0199f1e1-0c4d-7f0a-b3a5-6d1c9e2f8a77", "name": "How do you like it?" }
      }
    }
  ]
}
```

`status` says how sure `at` is, for example that the campaign is paused. It means the same as in
[the list in Vocator](../use/contacts.md#what-is-planned). When `paused` is `true`, nothing happens until someone continues the
campaign or the broadcast, also when `status` is `failed`. With `type` as `broadcast`, `broadcast` has the ID and the email, and
`run`, `campaign` and `step` are `null`. What plugins add to the list in Vocator is not in it.

## Pause, continue and end

- `POST /campaigns/{id}/pause` pauses a campaign, and `POST /campaigns/{id}/continue` ends the pause.
- `DELETE /campaigns/{id}/contacts/{contact}/runs` takes one contact out of the campaign, for example after they cancelled an order.

The activity log and the timeline of the contact name your app.
