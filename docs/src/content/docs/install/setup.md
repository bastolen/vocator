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
| Two-step login | Add a [passkey or an app](../use/sign-in.md), which every administrator needs                                              |
| Basics         | Choose the [time zone](../use/segments.md#time-zone) and the default country for phone numbers. Your browser fills in both |
| Server check   | See whether Vocator runs well, and copy the lines for the scheduled commands                                               |

Each step saves what you fill in. When you stop halfway, sign in on any device and you go on where you were. Until
someone presses **Finish setup**, administrators always come back to these steps. They share the progress, but everyone
adds their own second step. Colleagues with another role do not see the setup.

What is in [`.env`](settings.md) wins. The setup shows it, but you cannot change it there. When `.env` holds everything
that a step asks, that step is already done.

An administrator made with [`vocator admin:create`](commands.md#make-an-administrator) on a new Vocator gets the same
steps after signing in, from the second one.

## The server check

It changes nothing, and you can finish while something is still open.

- **Address:** whether you open Vocator at its `PUBLIC_URL`, and with https. See [Your own domain](domain.md).
- **Your IP address:** where Vocator sees you. When that is not your own address, a web server in front of Vocator does
  not pass it on. See [IP addresses](ip-addresses.md).
- **Email:** the mail service and the sender of the emails of Vocator itself. See [Email](../use/email.md).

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
