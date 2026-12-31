---
title: Your account
description: Change your name, email address, password, language, colours and Dot, and disconnect apps.
sidebar:
  order: 2
---

Open the menu with your name and choose **Your account**. On a phone, choose **Menu** at the bottom
first.

- **Name.** This is what others see.
- **Email address.** You sign in with it. With **Edit** for users in your [role](roles.md), you change it
  here. Otherwise you [request a change](#request-another-email-address).
- **Password.** Changing it signs you out everywhere else.
- **Language.** English or Dutch, only for this browser.
- **Theme.** Light, dark, or like your device. It goes with your account to other browsers.
- **Show Dot.** Whether you see [Dot](#dot). This goes with your account too.

Vocator sometimes asks for your password again before a change, such as a new email address. It asks
this again after 15 minutes.

## Dot

Dot is the coral dot of the logo as a small character with an invitation. Dot is in the first and the last step of the
[setup](../install/setup.md), in lists where nothing was made yet, and in the place of something that is deleted. Turn
off **Show Dot** to see an icon there. Error pages always show Dot.

To turn Dot off for everyone, go to **Settings**, then **General**, or set `SHOW_DOT=false` in
[`.env`](../install/settings.md). That goes before what people choose themselves. Contacts and visitors never see Dot.

## Connected apps

Under **Connected apps** you see which other apps work in Vocator for you, since when, and when they last did something.
An app is only there after you [allowed it](apps.md#connect-with-oauth). It can never do more than you.

Choose **Disconnect** to stop one right away. What it changed stays. You can connect it again from the app itself.

## Request another email address

1. Choose **Request email change**.
2. Enter the new address and choose **Send request**.

Administrators get an email about it. Until one of them approves it, you sign in with your current
address. After that, both addresses get an email. You also get one when your request is declined.

You can have one open request at a time, and make three in 24 hours. To change or stop a request, choose
**Withdraw**.
