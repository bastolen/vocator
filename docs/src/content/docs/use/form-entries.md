---
title: Form entries
description: See what people sent with a form, and which contact it went to.
sidebar:
  order: 8
---

Everything that someone sends with a [form](forms.md) is an entry. Open a form and choose **Entries**, or choose the
number in the list of forms. Who can see, change and delete entries depends on their [role](roles.md).

The newest entries of all forms are also on the [dashboard](dashboard.md).

## Find an entry

- **Search** looks in all answers.
- **Filter** has the period, and every question with options, a single checkbox or consent.
- **Columns** decides which answers you see in the list.

All of this is in the address of the page, so you can share or bookmark what you see. When a question is not in the form
any more, its answers stay. You then see the name of the question.

## What an entry has

- The answers. For consent, that is also the exact text that someone agreed to, and whether the box was ticked in
  advance.
- The page of your website with the form, and its `utm_` values. Vocator does not keep the rest of that address.
  Some websites and browsers do not say which page it is.
- The IP address. Everyone who can see entries sees it.

An answer for a [sensitive contact field](contact-fields.md) is hidden for people who may not see sensitive fields. They
do not find the entry by it either.

## Which contact gets the answers

1. When the form fills the **External ID**, that decides who it is.
2. Otherwise it is the email address.
3. The [duplicate rules](duplicates.md) count in the same way as for an import. When it is not clear who it is, Vocator
   adds a new contact and shows it as a possible duplicate.

Every answer with a contact field replaces what the contact had. An empty answer replaces nothing. An answer that the
field cannot hold only stays with the entry, and the entry says so.

Without an email address and an external ID, nobody knows who sent the entry. It then has no contact.

The [timeline](contacts.md#timeline-and-notes) of the contact shows which form someone sent, with their answers and what
changed. The IP address is not there.

When you merge contacts, the entries go to the contact that stays. When you delete a contact, their entries are deleted
too.

## Spam

Vocator looks at each entry before it goes to a contact:

- a field that people do not see has to stay empty;
- people need some time to fill in a form;
- there is a limit for how many entries come from one IP address in an hour;
- the browser solves a small puzzle. Visitors do not notice this. Without JavaScript there is no puzzle, and the other
  checks are stricter.

[Plugins](../plugins/form-questions.md#look-for-spam) can add their own checks.

An entry that looks like spam goes to the tab **Spam**, and changes no contact. The visitor sees the same message as
everyone else. Open the entry to see why it is there. Choose **Not spam** when it is real, and Vocator handles it as
every other entry.

:::note
When many people in one building use your form at the same time, such as at an open day, they can have the same IP
address. Look at the tab **Spam** afterwards.
:::

## Delete an entry

Open it and choose **Delete entry**. The answers go away for good. What they changed in the contact stays.
