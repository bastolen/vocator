---
title: When a screen stops working
description: Find out what went wrong, with the code on the screen.
sidebar:
  order: 8
---

When a screen of Vocator stops working, people see a page that says so, with a button to try again. On that page is a
code, such as `K7Q4-M2XD`. They can give that code to an administrator.

Search for it in the log of Vocator:

```bash
docker compose logs app | grep K7Q4-M2XD
```

You get one line, with the time, the version of Vocator, the address of the screen and the technical error. Put that
line in [an issue on GitHub](https://github.com/bastolen/vocator/issues), so it can be repaired. Read it first, because the error
can have a word in it that is only for your company.

The line does not say who it happened to, their IP address or what they filled in. It leaves out email addresses, and
what is after the `?` in an address.

There is no code when Vocator cannot be reached, or when nobody is signed in. Vocator writes at most five crashes a minute
for one person.

For visitors of a landing page or a form, see [when a page does not work](../use/pages.md#when-a-page-does-not-work).
