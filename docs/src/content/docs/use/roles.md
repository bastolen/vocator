---
title: Roles
description: Decide what people may do, and with whose work.
sidebar:
  order: 4
---

A role decides what people may do. Everyone has one role. Administrators manage them in **Settings**,
under **Users and roles**, on the tab **Roles**.

The role **Administrator** may do everything, and cannot be changed. Only administrators manage roles
and plugins.

## Make a role

1. Choose **New role**, and give it a name and a few words on what it is for.
2. Open each part of Vocator that it is about, and choose what it may do there.
3. Choose **Save**.

You can only delete a role that nobody has.

## Parts of Vocator

Open a part to choose what the role may do there. When it is closed, you still see what you chose. The
choices have the same names everywhere:

- **View**: see what is there.
- **Edit**: change it, and add something new.
- **Delete**: delete it, and for what goes in the [bin](bin.md) also restore it or delete it for good.

Whoever may edit or delete can also view.

| Part                 | View                                                                                                                                                                                                                                                                               | Edit                                                                                                                                                                                                  | Delete                                                                             |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| **Contacts**         | See [contacts](contacts.md) with their details, tags, owner, notes and timeline                                                                                                                                                                                                    | Add and change contacts, and write notes                                                                                                                                                              | Delete a contact for good                                                          |
| **Contact fields**   | See the settings of [contact fields](contact-fields.md)                                                                                                                                                                                                                            | Add, change and move fields, and everything with groups                                                                                                                                               | Delete, restore and erase fields                                                   |
| **Duplicate rules**  | See the [rules](duplicates.md#rules) that find duplicates                                                                                                                                                                                                                          | Add, change and order rules                                                                                                                                                                           | Delete a rule                                                                      |
| **Segments**         | See the rules of [segments](segments.md) and how many people are in them. To see who, someone also needs **View** for contacts                                                                                                                                                     | Make, change and copy segments, and add or remove people by hand                                                                                                                                      | Delete a segment                                                                   |
| **Scores**           | See [scores](scores.md) with their levels. To see those of a contact, someone also needs **View** for contacts                                                                                                                                                                     | Make, change and delete scores and their levels. To change the points of a contact, someone needs **Edit** for contacts                                                                               |                                                                                    |
| **Campaigns**        | See every [campaign](campaigns.md)                                                                                                                                                                                                                                                 | Make, change, rename and copy campaigns. They can use a sensitive contact field, but never see what is in it                                                                                          | Delete a campaign                                                                  |
| **Emails**           | See every email with its versions, copy the HTML, and see every picture and PDF                                                                                                                                                                                                    | Make, change, copy and publish emails, send tests, and add pictures and PDFs                                                                                                                          | Delete an email with all its versions, and pictures and PDFs                       |
| **Patterns**         | See every pattern and where it is used, and insert them in emails                                                                                                                                                                                                                  | Make, change and rename patterns. To make or publish a synced one, someone also needs **Edit** for emails                                                                                             | Delete a pattern                                                                   |
| **Forms**            | See every form                                                                                                                                                                                                                                                                     | Make, change, rename and publish forms                                                                                                                                                                | Delete a form. When it has entries, someone also needs **Delete** for form entries |
| **Form entries**     | See [what people sent](form-entries.md), with their IP address                                                                                                                                                                                                                     | Say that an entry is not spam. It can then add or change any contact                                                                                                                                  | Delete an entry                                                                    |
| **Categories**       | See the [categories](categories.md), with what is in them that someone may see                                                                                                                                                                                                     | Make, change and rename categories. To put an item in a category, someone needs **Edit** for that item, and **View** for categories                                                                   | Delete a category                                                                  |
| **Landing pages**    | See every [landing page](pages.md)                                                                                                                                                                                                                                                 | Make, change, rename, publish and unpublish pages, and change their address                                                                                                                           | Delete a page                                                                      |
| **Users**            | See who can sign in, and with which role                                                                                                                                                                                                                                           | Invite and change people, also the email address of others and their own, decide about [email change requests](users.md#email-change-requests), switch people off, and send a link for a new password | Delete anyone, except administrators                                               |
| **General settings** | See the [time zone](segments.md#time-zone), the [default country](duplicates.md#exact-or-fuzzy), the [websites that may show forms](forms.md#allowed-websites), the settings and views of [website tracking](website-tracking.md), and when [commands](../install/commands.md) ran | Choose the time zone, the country and the websites, and change website tracking                                                                                                                       |                                                                                    |
| **Email**            | See which [mail services and senders](email.md) Vocator has                                                                                                                                                                                                                        | Change them. Whoever manages a service can read the links to sign in                                                                                                                                  |                                                                                    |
| **Plugins**          | See which plugins there are, and what went wrong with one                                                                                                                                                                                                                          |                                                                                                                                                                                                       |                                                                                    |
| **API**              | See which [apps](apps.md) can use the API, what they may do and their requests                                                                                                                                                                                                     | Make and change apps, and make new keys. An app never gets more than whoever makes it                                                                                                                 | Delete any app                                                                     |
| **Activity**         | See what everyone did, and from which IP address                                                                                                                                                                                                                                   |                                                                                                                                                                                                       |                                                                                    |

**Campaigns** also has **Run**: put a campaign [live](campaigns.md#put-it-live), add people to it, take them out, pause
and stop it, and solve steps that do not work. This also covers the emails in it, so it needs no permission to send emails.

**Emails** has two more. **Send to one person** is for a published [email to a contact](emails.md#send-it-to-a-contact) that this
person may see. **Send broadcasts** is for emails to [segments](emails.md#send-it-to-segments). Nobody gets them with **Edit**,
because an email cannot be taken back.

**Library** has one choice, **See files through the API**, for an [app](apps.md). In Vocator, everyone who may see emails, forms or landing pages
sees the [library](library.md).

**Themes** has one choice of its own, **Manage**: upload, replace and delete [themes](themes.md), choose the
one for everything new, and delete templates.

You install and remove plugins [on the server](../plugins/add.md). [Plugins](../plugins/add.md) can add
their own part here or a choice in one of these parts, which then has the title of the plugin behind it.

These rules always count:

- Only an administrator can change, switch off or delete an administrator, or make someone one.
- Nobody can change a person whose role can do more than their own, or give such a role to anyone.
- Without **Edit** for users, someone can only request another email address for themselves.
- Whoever may delete users can delete everyone except administrators, also people whose role can do
  more than their own.

## With whose work

Some permissions are about items that belong to someone. For those, you choose how far they go:

For [contacts](contacts.md), this is about the owner. Whoever only sees their own does not see contacts
without an owner.

| Choice             | What it means                      |
| ------------------ | ---------------------------------- |
| **Everyone’s**     | All items                          |
| **Same role**      | Items of people with the same role |
| **Only their own** | Only their own items               |

## Export

For [contacts](export.md) and for [form entries](form-entries.md#export-entries) there is also **Export**, to download
them as a file. A new role does not have it, because
someone can take a whole file of personal details along.

## Send entries through the API

For form entries there is also **Send through the API**. It is for an [app](apps.md) that [sends entries](../api/forms.md), and for the
people who may give an app that permission.

## Start campaigns through the API

For campaigns there is also **Start through the API**. It is for an [app](apps.md) that [starts campaigns](../api/campaigns.md) for
contacts, and for the people who may give an app that permission. Pausing a campaign and ending runs needs **Run**.

## See website visits through the API

For contacts there is also **See website visits through the API**. It is for an [app](apps.md) that [reads visits](../api/contacts.md#website-visits),
and for the people who may give an app that permission. In Vocator itself, everyone who can see a contact also sees their
[visits](website-tracking.md#in-the-timeline).

## Sensitive fields

For contacts there is also **See sensitive fields**. Without it, someone does not see the values of
[contact fields](contact-fields.md) that are sensitive, and cannot open a [segment](segments.md) with a rule about one.
