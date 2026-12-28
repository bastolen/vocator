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
2. Choose how it connects: with an **API key** or with [**OAuth**](#connect-with-oauth). You cannot change this later.
3. Choose what it may do. At first, that is nothing. You can only give what you may do yourself for
   everyone's items, because an app is not limited to the contacts of one owner.
4. Choose limits, if you want. With a **last day**, the app stops by itself after it.
5. Copy the key or the secret and put it in the other system. You see it only this once.
   Later, the page of the app shows only its start and its end, such as `voc_abc…wxyz`.

Vocator asks for your password first, when you did not type it a short while ago.

Administrators can also let the app work only from some IP addresses. Then a key is of no use to someone
who found it somewhere else. Others do not see that list.

## Connect with OAuth

With an API key, the other system sends the same key with every request. That is the simplest. Choose **OAuth**
when the other system asks for it, or when people should connect it to their own account. The app then gets a token
that works for one hour, and renews it by itself.

You also choose who it works for:

- **For a user.** Someone chooses to connect in the other app, signs in to Vocator, sees what the app wants and allows it.
  It can never do more than the app and that person may both do at that moment. When someone only sees their own contacts, so does the app.
- **Without a user.** The system does its work by itself, and sees the items of everyone, as with a key.

For an app that works for users, fill in the **Redirect URLs**: where people go back to after they allowed it. The other app
tells you which. Turn **The app can keep a secret** off for an app on a phone or a computer, or one that only runs in the
browser. It then has no secret, and Vocator asks people to allow it each time they connect it.

The page of the app shows the client ID and the addresses that the other app needs.
[How a developer uses them](../api/oauth.md)

### Who uses an app

**Users** on the page of an app shows who connected it, and when it last did something for them. You need permission to see
users for this. Administrators can disconnect someone there. Everyone can also do that [for themselves](account.md#connected-apps).

When nobody used a connection for 30 days, it stops. When you switch off or delete a user, their connections stop right
away. The app keeps working for others.

## Let an app manage users

An app that may edit or delete users also needs roles. Choose them in the same part, **Users**, under **Roles the app may give**. At first, none is on, and
the app can only see users.

- It can only invite, change and delete people with a role that you chose. That limits what someone can do who steals the key.
- You can only choose roles that can do no more than you.
- An app can never change administrators, or make someone one.

[What an app can do with users](../api/users.md)

## Make a new key or secret

Did you lose the key, or did someone see it who should not? Choose **New key**, or **New secret** for an app with OAuth.
The app stays the same, with its permissions, requests and client ID. You choose what happens with the old one:

- **It stops right away**, for one that someone else may have seen. With OAuth, the tokens that the app uses now stop
  too. It gets new ones with the new secret, so nobody has to connect it again.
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

It stops working right away for everyone, and its list of requests goes away. What it changed in Vocator stays, and the
timelines of contacts still have its name.

When you delete a user, the apps that they made keep working, and Vocator says which ones these are.
