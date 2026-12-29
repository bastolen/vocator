---
title: Security
description: Protect your account with a second step or a passkey, and see where you are signed in.
sidebar:
  order: 3
---

You find this in **Settings**, under **Your account**, on the tab **Security**.

Administrators need an authenticator app or a passkey. Vocator asks them to add one before they can go
on. For everyone else it is optional.

## A second step

With a second step, your password alone is not enough to sign in.

- **Authenticator app.** An app on your phone shows a new code every 30 seconds.
- **Codes by email.** You get a code each time you sign in. This is not there for administrators, for
  someone who uses an app, or when Vocator has no [mail server](../install/settings.md).

When you add an app, codes by email are switched off.

## Backup codes

You get ten backup codes when you add your first second step or passkey. With one of them you can sign
in without your phone. Each works once. Keep them in a safe place, because Vocator shows them only
once. You can make new ones, and the old ones then stop working.

## Passkeys

A passkey lets you sign in with your fingerprint, your face or the PIN of your device, without a
password or a code. You can add more than one. As soon as you have a passkey, your password alone is no
longer enough to sign in.

Passkeys need an address with `https://`, or `http://localhost`.

## Devices

You see each browser where you are signed in, and since when. Sign out one that you do not know, and
[change your password](account.md).

Vocator sends you an email when something changes in how you sign in. If that was not you, change your
password and tell an administrator.

## Lost your phone

1. Sign in with a backup code or a passkey.
2. Remove the old app, or add the new one. An administrator cannot remove the last one, so first add
   the new one.

Without those, ask an administrator to choose **Reset second step** in the menu behind your name, under
**Users**. This also removes your passkeys and signs you out everywhere. After that you sign in with
only your password, so add a new second step at once.

An administrator who cannot sign in, and has nobody to ask, can
[do this on the server](../install/commands.md#take-away-a-second-step).
