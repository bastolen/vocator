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
- [forms](#forms), with their entries
- [landing pages](#landing-pages), with their addresses and views
- [campaigns](#campaigns), with their versions and results
- [segments](#segments), with their rules and choices by hand
- [patterns and themes](#patterns-and-themes)
- [templates](emails.md#templates) that people saved from an email
- [contact fields](contact-fields.md#delete-a-field), with the values of all contacts. They are also under **Deleted fields**
- [pictures and PDFs](#files) from the library
- what a [plugin](../plugins/bin.md) puts there

Everything else that you delete is gone right away, such as contacts, notes, users and a single entry
of a form.

## Find something

The bin shows what it is, who deleted it and when, and how many days are left. Search by name, or choose a **Kind**. Both
are in the address of the page, so you can send someone a link.

You see the kinds that your [role](roles.md) may delete. Without the permission to manage themes, you only see the templates that
you saved yourself.

## Restore

Choose **Restore**. It comes back at the same place, with everything that belongs to it. If something that it needs is gone too,
such as a merge tag, it says so at that place, as always. For what is published or live, the
[dashboard](dashboard.md#the-parts) says so too.

A name is free as soon as something is in the bin. If there is a new template, segment or theme with
that name, the restored one gets a number, such as "Newsletter 2".

## Emails in the bin

For everyone outside Vocator, nothing changes about the emails that they got: the links, the online version and unsubscribing
keep working. After you restore an email, its results have everything, also the clicks from the time in the bin.

Nobody can send an email that is in the bin. A [form](forms.md) that sends it says at the
[entry](form-entries.md#what-happened-with-an-entry) that this did not work. After you restore it, new entries get the email again,
and Vocator [tries again](../install/commands.md#try-form-actions-again) what failed.

## Forms

Visitors do not see a form in the bin, and nobody can send it. After you restore it, it is back on the same pages.

All its entries come along. Until you restore the form, nobody can see, search or export them. To delete a form with entries, you also
need the permission to delete entries.

[How long entries stay](form-entries.md#how-long-entries-stay) goes on in the bin. When you delete a contact, their entries go
there too. Actions that did not work are only [tried again](../install/commands.md#try-form-actions-again) after you
restore the form, up to seven days after someone sent it.

## Landing pages

Visitors get "not found", also with a link in an email that you sent. After you restore the page, its address and its
earlier addresses work again.

If another page has the address now, Vocator says so before you restore. The page then gets a number behind its address, and
is not published. An earlier address stays with the page that has it now.

If it was the home page, it is that again, unless someone chose another one in the meantime.

## Campaigns

Stop a campaign before you delete it. Who was still in it, leaves it. It comes back stopped, with all its versions and
results, and those people do not go on.

## Segments

Nobody can choose a segment in the bin, and it is not updated. It comes back with its rules, and with whoever someone
added or removed by hand. The next [`segment:update`](../install/commands.md) finds out who is in it now.

You cannot delete a segment while another one has a rule about it. But both can be in the bin, and you can restore only
the other one. As long as the first one is gone:

- a rule that someone **is in** it is true for nobody
- a rule that someone is **not in** it is true for everyone

The rule itself never changes. After you restore the first one too, it works again. Until then, Vocator warns you when you
choose the other one for a broadcast or a campaign, and the dashboard says it.

## Patterns and themes

Emails and pages keep the blocks of a deleted synced [pattern](patterns.md) as normal blocks. After you restore it, they follow the
pattern again, except where someone saved those blocks in the meantime.

A [theme](themes.md) comes back with its own templates and patterns. Emails, pages and forms keep its look all the time. If it was the
theme for everything new, it is that again, unless someone chose another one in the meantime.

## Files

A picture or PDF in the bin has another address, which starts with `/media/trashed/`. Only people who see it in the bin can open that. **Open** shows
the file, and under its name is the alt text of a picture.

After you restore a file, it has its old address again, and everything that used it shows it again.

If another file has that address now, Vocator says so before you restore. The restored file then gets a number behind its address, and what used
it keeps showing the other file.

## Delete for good

Choose **Delete for good** to not wait for 30 days. You cannot undo this.

- Of an email, the draft, the versions and the results go away. What contacts got stays in their timeline. Links that you
  [fixed](emails.md#fix-a-link) open their old address again.
- Of a form, all entries go away, and so do [anonymous contacts](contacts.md#anonymous-contacts) who then have no entry left.
  Until then, those contacts stay.
- Of a landing page, the views go away, and of a campaign the results.
- Of a pattern or theme, what uses it keeps its blocks or its look.
- Of a contact field, the values of all contacts go away.
- Of a picture or PDF, the file itself goes away.

After 30 days, the command [`bin:clean-up`](../install/commands.md#clean-up-the-bin) on the server does the same. For contact fields,
[`cleanup:run`](../install/commands.md#clean-up) does it. If they do not run, everything stays in the bin.
