---
title: Apps for the API
description: Let another system work with Vocator, and see what it does.
sidebar:
  order: 5
---

Another system, such as your webshop, works with Vocator through the [API](../api/start.md). For each one
you make an **app** in **Settings → API**. Your [role](roles.md) needs the permissions for **API**.

## Make an app

1. Choose **New app** and give it the name of the other system.
2. Choose what it may do. At first, that is nothing. You can only give what you may do yourself for
   everyone's items, because an app is not limited to the contacts of one owner.
3. Choose limits, if you want. With a **last day**, the app stops by itself after it.
4. Copy the key and put it in the other system. You see it only this once.
   Later, the page of the app shows only its start and its end, such as `voc_abc…wxyz`.

Vocator asks for your password first, when you did not type it a short while ago.

Administrators can also let the key work only from some IP addresses. Then it is of no use to someone
who found it somewhere else. Others do not see that list.

## Let an app manage users

An app that may edit or delete users also needs roles. Choose them in the same part, **Users**, under **Roles the app may give**. At first, none is on, and
the app can only see users.

- It can only invite, change and delete people with a role that you chose. That limits what someone can do who steals the key.
- You can only choose roles that can do no more than you.
- An app can never change administrators, or make someone one.

[What an app can do with users](../api/users.md)

## Make a new key

Did you lose the key, or did someone see it who should not? Choose **New key**. The app stays the same,
with its permissions and requests. You choose what happens with the old key:

- **It stops right away**, for a key that someone else may have seen.
- **It works for 24 more hours**, so the other system keeps working until you have changed it.

You can only change an app, or make a new key for it, when you may do everything that the app and its roles may do. That
is also so for an app that you made yourself.

## Before the last day

14 days and 1 day before the end, whoever made the app gets an email. When that person is gone, the
administrators get it. For this, [`api:app:notify`](../install/commands.md#warn-about-apps) has to run
on the server every day.

With a later last day, the app goes on with the same key, also when it had already stopped.

## See what an app does

On the page of an app, **Requests** shows what it asked for in the last 7 days, whether that worked and how
long it took. Choose **Only errors** to find a problem. What was in a request is never kept. Only
administrators see the IP addresses. When an app is over its limit, the list has only the first refused
request of each minute.

The list of apps says so when nobody used one for 90 days. Delete the ones you do not need any more.

## Delete an app

Its key stops working right away, and its list of requests goes away. What it changed in Vocator stays, and the
timelines of contacts still have its name.

When you delete a user, the apps that they made keep working, and Vocator says which ones these are.
