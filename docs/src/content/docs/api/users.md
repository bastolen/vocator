---
title: Work with users
description: Invite, change and delete the people who work in Vocator.
sidebar:
  order: 6
---

With these requests, a staff list or another system can keep the [users](../use/users.md) of Vocator up to date.

## Which users an app can change

Whoever makes the app chooses [which roles it may give](../use/apps.md#let-an-app-manage-users). It can only invite, change and
delete people with one of those roles. For anyone else, the answer is `role-not-chosen`. An app can never change an
administrator, or make someone one.

`GET /roles` gives the roles, and `mayGive` says which ones the app can use.

## Invite someone

```bash
curl https://vocator.example.com/api/v1/users \
  --header "Authorization: Bearer $VOCATOR_KEY" \
  --header "Content-Type: application/json" \
  --data '{
    "email": "noor@example.com",
    "name": "Noor Bakker",
    "roleId": "0199f1a0-0a1b-7c2d-9e3f-405162738495",
    "language": "nl"
  }'
```

They get an email with a link to choose a password, which works for 48 hours. The link is not in the answer, so an
app can never sign in as someone else. When Vocator [cannot send email](../use/email.md), the answer is `cannot-email` and nobody is added.

Did the email not arrive, or is the link too old? Someone can send a new one in Vocator.

## Change or delete someone

`PATCH /users/{id}` changes only what you send.

- With `"active": false`, they are signed out at once and cannot sign in. Their account stays.
- After another email address, both the old and the new address get an email about it. Links that went to the old one stop.
- After `DELETE /users/{id}`, their contacts stay, without an owner. Apps that they made keep working.

An app that [works for a user](oauth.md) can also only give roles that this user can give, and cannot change their own account.

The [activity log](../use/activity.md) has every change, with the name of the app.
