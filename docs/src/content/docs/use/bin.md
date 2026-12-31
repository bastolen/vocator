---
title: Bin
description: Restore what you deleted, or delete it for good.
sidebar:
  order: 8
---

What you delete goes in the bin. It stays there for 30 days, and until then you can restore it. The bin is in
**Settings**, under **Contacts and content**. The menu with the three dots above a list, such as the emails, has **Open bin**. That
shows only what was deleted from that list.

These go in the bin:

- [emails](emails.md#copy-or-delete), with all their versions, results and [categories](categories.md)
- [templates](emails.md#templates) that people saved from an email
- [contact fields](contact-fields.md#delete-a-field), with the values of all contacts. They are also under **Deleted fields**
- what a [plugin](../plugins/bin.md) puts there

Everything else that you delete is gone right away, such as contacts, notes, entries of forms and users.

## Find something

The bin shows what it is, who deleted it and when, and how many days are left. Search by name, or choose a **Kind**. Both
are in the address of the page, so you can send someone a link.

You see the kinds that your [role](roles.md) may delete. Without the permission to manage themes, you only see the templates that
you saved yourself.

## Restore

Choose **Restore**. It comes back at the same place, with everything that belongs to it. If something that it needs is gone too,
such as a picture or a merge tag, it says so at that place, as always. For a published email, the
[dashboard](dashboard.md#the-parts) says so too.

A name is free as soon as something is in the bin. If a template with that name was saved in the meantime, the restored one gets a
number, such as "Newsletter 2".

## Emails in the bin

For everyone outside Vocator, nothing changes about the emails that they got: the links, the online version and unsubscribing
keep working. After you restore an email, its results have everything, also the clicks from the time in the bin.

Nobody can send an email that is in the bin. A [form](forms.md) that sends it says at the
[entry](form-entries.md#what-happened-with-an-entry) that this did not work. After you restore it, new entries get the email again,
and Vocator [tries again](../install/commands.md#try-form-actions-again) what failed.

## Delete for good

Choose **Delete for good** to not wait for 30 days. You cannot undo this.

- Of an email, the draft, the versions and the results go away. What contacts got stays in their timeline. Links that you
  [fixed](emails.md#fix-a-link) open their old address again.
- Of a contact field, the values of all contacts go away.

After 30 days, the command [`bin:clean-up`](../install/commands.md#clean-up-the-bin) on the server does the same. For contact fields,
[`cleanup:run`](../install/commands.md#clean-up) does it. If they do not run, everything stays in the bin.
