---
title: Users
description: Invite people, change their role and switch them off.
sidebar:
  order: 3
---

You find them in **Settings**, under **Users and roles**. Administrators can do everything here. Others see what
their [role](roles.md) allows.

![The page Users, with a role and a status for each person](../../../assets/users-light.png)

## Invite someone

1. Choose **Invite someone**.
2. Enter their email address and choose a [role](roles.md).
3. Choose **Send invitation**, or **Copy the link instead** to pass it on yourself.

The link works once, for 48 hours. You can make a new one in the menu behind their name.

## Change someone

| To do this                                      | Choose                             |
| ----------------------------------------------- | ---------------------------------- |
| Give them another role                          | The role next to their name        |
| Help them with a new password                   | **Send a link for a new password** |
| Stop them from signing in, and keep the account | **Switch off**                     |
| Remove the account for good                     | **Delete**                         |

An [app](apps.md#let-an-app-manage-users) can also invite, change and delete people, but never administrators.

When someone made [apps for the API](apps.md), those keep working after **Switch off** and **Delete**.
Vocator says which ones these are before you delete someone.

Switching someone off signs them out at once. Their work stays. You cannot change your own role,
switch yourself off or delete yourself, so there is always an administrator.

## Email change requests

People without **Edit** for users cannot change their own email address. They
[request it](account.md#request-another-email-address), and all administrators get an email with a link to
the request. Opening the link changes nothing.

Open requests are at the top of **Users**. Choose **Approve** or **Decline**. Whoever may change the
address of that person can do this, so it does not have to be an administrator. When Vocator cannot send
email, the requests are still there.

When someone else already has the new address, you can only decline. Vocator does not tell this to the
person who asked.

A request ends by itself when the person is switched off or deleted, or gets another address.
