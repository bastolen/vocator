---
title: Email
description: Choose the mail server and sender for the emails of Vocator.
sidebar:
  order: 6
---

Vocator sends invitations, links for a new password, codes to sign in and messages about the security
of an account. Set a mail server for that in **Settings**, under **Email**. Without one, administrators
copy the links and pass them on themselves.

## Set the mail server

1. Fill in what your email provider gives you: the server, port, username and password. If you have
   one line that starts with `smtp://` or `smtps://`, choose **SMTP URL** and paste it.
2. Fill in the sender. Your mail server has to allow this address.
3. Choose **Save**. Vocator first sends a test email to your own address. Without a change, it
   sends nothing.
4. Check that the email arrived.

Vocator only saves settings that it could send that email with. If sending does not work, it says why,
and keeps using the settings that you had. What you typed stays on the screen. Correct it, or choose
**Back to the saved settings**.

You can do this 20 times in an hour. Vocator can ask for your password first.

| Security | When to choose it |
| --- | --- |
| TLS | Encrypted from the start, usually on port 465 |
| STARTTLS | Switches to encryption first, usually on port 587 |

Vocator does not send anything without encryption, except to a mail server on the same computer. For a
Vocator in Docker, every mail server is on another computer.

## The password

Vocator encrypts the password and never shows it again. Leave the field empty to keep it. When you
change the server, port, security or username, fill in the password again.

:::caution
Whoever manages the mail server can read every email of Vocator, with the links to sign in. Only give
the permission to change it to people you would also trust as an administrator.
:::

## When Vocator could not save

| Vocator says | What to check |
| --- | --- |
| It cannot be reached, or does not answer | The name and the port. Some hosting companies block these ports |
| There is no safe connection | The security and the port that belongs to it, and the certificate of the server |
| It refuses the username or password | Some providers want a separate password for apps |
| It refuses the sender or your own address | Whether your provider lets you send from this sender |

## You cannot change it

The mail server is then in the file `.env` on the server, which always wins. See
[Settings](../install/settings.md#email).

## Who can see and change it

Only administrators, until you give a [role](roles.md) the permission. The
[activity log](activity.md) says who changed these settings, but not to what.
