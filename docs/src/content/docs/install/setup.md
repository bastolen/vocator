---
title: Setup
description: The steps after installing Vocator, and how to open them again.
sidebar:
  order: 1.5
---

After [installing Vocator](quick-start.md), open its address. These steps follow:

| Step           | What you do                                                                                                                |
| -------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Your account   | Fill in your name, email address and password. You are the first administrator, and signed in right away                   |
| Two-step login | Add a [passkey or an app](../use/security.md), which every administrator needs                                             |
| Basics         | Choose the [time zone](../use/segments.md#time-zone) and the default country for phone numbers. Your browser fills in both |
| Email          | Choose the [mail service](../use/email.md) and the first sender. You can skip this                                         |
| Website        | Switch on [website tracking](../use/website-tracking.md) and copy the code for your website. You can skip this             |
| Colleagues     | Invite people, by email or with a link to pass on. You can skip this                                                       |
| Server check   | See whether Vocator runs well, and copy the lines for the scheduled commands                                               |

Each step saves what you fill in. When you stop halfway, sign in on any device and you go on where you were. Until
someone presses **Finish setup**, administrators always come back to these steps. They share the progress, but everyone
adds their own second step. Colleagues with another role do not see the setup.

What is in [`.env`](settings.md) wins. The setup shows it, but you cannot change it there. When `.env` holds everything
that a step asks, that step is already done.

A step that you may skip has the button **Skip for now**. It stays in the list, so you can go back to it.
[Plugins](../plugins/setup.md) can add steps of their own, which you can always skip.

An administrator made with [`vocator admin:create`](commands.md#make-an-administrator) on a new Vocator gets the same
steps after signing in, from the second one.

[Dot](../use/account.md#dot) is there in the first and the last step. With `SHOW_DOT=false` in `.env`, the setup is without Dot
from the start.

## Email

Vocator needs a mail service for invitations, new passwords and everything you send to contacts. Choose a mail server with
SMTP, Amazon SES, Mailjet or a service of a plugin. **Save and continue** first sends a test email to your own address,
and only saves what works. With a mail service in `.env`, this step shows what is set, without any password, and you can
send a test email.

You add more senders and services later under **Settings → Email**.

## Website

This switches on [website tracking](../use/website-tracking.md) for the websites that you fill in, and shows the code to
put on every page. It counts views per page. All other choices are under **Settings → Websites**.

## Colleagues

A new Vocator only has the role Administrator, which may do everything. So this step suggests the role **Marketing**: all
contacts, segments, campaigns, emails, forms and landing pages, but no settings, no users and no
[sensitive fields](../use/contact-fields.md). Vocator makes this role with your first invitation. After that you can change it like
any other [role](../use/roles.md).

As long as Vocator cannot send email, you get a link to pass on. It works once, for 48 hours. Later you invite people under
**Settings → Users**.

## The server check

It changes nothing, and you can finish while something is still open.

- **Address:** whether you open Vocator at its `PUBLIC_URL`, and with https. See [Your own domain](domain.md).
- **Your IP address:** where Vocator sees you. When that is not your own address, a web server in front of Vocator does
  not pass it on. See [IP addresses](ip-addresses.md).
- **Email:** the mail service and the sender of the emails of Vocator itself. See [Email](../use/email.md).

A plugin can add a line of its own.

Below that are the lines for your crontab, which start the [scheduled commands](commands.md#run-commands-on-a-schedule).
When you already added `crontab.txt` of the install script, you can skip them. Otherwise:

1. Fill in the folder of Vocator on your server. Inside Docker, Vocator cannot see that itself.
2. Choose how many times an hour the frequent commands run.
3. Copy the lines, and paste them at the bottom of `crontab -e` on your server.

Vocator does not save the folder or the number of times. **Settings → Server → Commands** shows when each command ran last.

## Open the setup again

**Finish setup** closes the setup for every administrator. To go through the steps again, go to **Settings → General**
and choose **Open the setup**. What you set before is filled in. As soon as you open another page, the setup closes
again. Only administrators have this button.
