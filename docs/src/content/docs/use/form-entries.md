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
- **Filter** has the period, entries where something went wrong, and every question with options, a single checkbox or
  consent.
- **Columns** decides which answers you see in the list.

All of this is in the address of the page, so you can share or bookmark what you see. When a question is not in the form
any more, its answers stay. You then see the name of the question.

## What an entry has

- The answers. For consent, that is also the exact text that someone agreed to, and whether the box was ticked in
  advance.
- The page of your website with the form, and its `utm_` values. Vocator does not keep the rest of that address.
  Some websites and browsers do not say which page it is.
- The IP address. Everyone who can see entries sees it.
- The app, when the entry came [through the API](../api/forms.md).

An answer for a [sensitive contact field](contact-fields.md) is hidden for people who may not see sensitive fields. They
do not find the entry by it either.

## Which contact gets the answers

Every entry gets a contact, except suspected spam. Vocator looks at these, in this order. The first one that finds someone
decides:

1. The **Vocator ID**. The ID of a contact that was merged leads to the one that stayed.
2. The **external ID**.
3. The **email address**. The [duplicate rules](duplicates.md) count in the same way as for an import. When it is not
   clear who it is, Vocator adds a new contact and shows it as a possible duplicate.
4. The browser, when [website tracking](website-tracking.md#recognize-people) recognizes it.
5. Otherwise, Vocator adds an [anonymous contact](#anonymous-contacts).

A new external ID or email address adds a normal contact.

Every answer with a contact field replaces what the contact had. An empty answer replaces nothing. An answer that the
field cannot hold only stays with the entry, and the entry says so.

When only the browser says who it is, the answers change nothing about a normal contact, because two people can share a
browser.

### When the answers point to different contacts

The entry is never refused. The highest in the list above wins, and the entry shows which answers were not used and why.

| What someone filled in                                             | What happens                                                                                                                      |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| The Vocator ID of Eva, and the email address or external ID of Tom | The entry goes to Eva. Tom keeps his address and ID, and the two show as [possible duplicates](duplicates.md#possible-duplicates) |
| The Vocator ID of Eva, and a new email address                     | Eva gets the new address                                                                                                          |
| The Vocator ID of an anonymous contact, and the address of Tom     | The anonymous contact becomes part of Tom, with its entries                                                                       |
| An ID that nobody has, or of a deleted contact                     | It counts as not filled in                                                                                                        |
| An external ID that two contacts share                             | It counts as not filled in                                                                                                        |

### Anonymous contacts

Without anything that says who it is, the entry gets a new [anonymous contact](contacts.md#anonymous-contacts), with the
answers such as a name and phone number. The same person gets another one the next time, unless the form has the Vocator ID
or website tracking follows the browser. A form sets no cookie of its own.

- It gets no emails, and its entry starts no campaign.
- Consent for marketing emails stays with the entry, and subscribes nobody.
- When it becomes part of another contact, its entries, tags and timeline go along. Its details only fill what is empty
  there. The timeline says what did not stay.
- It is deleted together with its last entry, unless it has a note, an owner or website visits.
  [`visit:clean-up`](../install/commands.md#clean-up-visits) deletes one with visits later.

Entries from before Vocator did this can have no contact, and stay as they are.

The [timeline](contacts.md#timeline-and-notes) of the contact shows which form someone sent, with their answers and what
changed. The IP address is not there.

When you merge contacts, the entries go to the contact that stays. When you delete a contact, their entries are deleted
too.

## What happened with an entry

When the form has [actions](forms.md#actions), the entry shows each of them under **What happened after sending**. When
one failed, you see why. The [dashboard](dashboard.md) also shows it under **Needs attention**.

Choose **Try again** when the problem is solved, such as when there is a mail server now. What went well does not happen
again. The command [`form:entry:retry`](../install/commands.md#try-form-actions-again) does the same by itself, for 7
days.

**Skipped** means that trying again does not help, such as when nobody filled in an email address, or when that address got
enough emails today.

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
every other entry, with the actions of the form. For spam, no action runs.

When a [campaign](campaigns.md#a-form) starts with this form, Vocator asks what happens there. Both choices are on at first:

- **Start the campaigns of this form**, as with every other entry.
- **End the route for suspected spam**, when the entry is on [such a route](campaigns.md#suspected-spam). Without this, the
  steps that are left there still happen.

:::note
When many people in one building use your form at the same time, such as at an open day, they can have the same IP
address. Look at the tab **Spam** afterwards.
:::

Entries that come [through the API](../api/forms.md) skip these checks, because Vocator does not see the visitor. The other
system has to keep spam out.

## Export entries

Choose **Export** above the list to download the entries as a CSV file. It has the entries that you see in the list, with
your search and filters, also those on other pages. Under **Columns** you choose what goes along, such as the page and the
IP address.

Your [role](roles.md) needs **Export** for form entries, and Vocator asks for your password when you did not give it in the
last 15 minutes. Answers for sensitive contact fields are only there when you may see those.

The file looks the same as an [export of contacts](export.md#what-the-file-looks-like). The timeline of each contact says
who exported their answers, and the [activity log](activity.md) says how many entries it was.

## How long entries stay

Vocator keeps entries until you delete them. With **How long entries stay** above the list, you choose after how many days
the entries of this form are deleted. That also counts for the entries that you have now,
and for those of a form in the [bin](bin.md#forms).

Suspected spam goes away after 30 days, or sooner when you chose fewer days.

The command [`form:entry:clean-up`](../install/commands.md#clean-up-form-entries) deletes them, so put it on a schedule.
The contacts stay, with everything that the entries changed. Only an [anonymous contact](#anonymous-contacts) goes with its
last entry.

## Delete an entry

Open it and choose **Delete entry**. The answers go away for good. What they changed in the contact stays.
An [anonymous contact](#anonymous-contacts) goes with its last entry.
