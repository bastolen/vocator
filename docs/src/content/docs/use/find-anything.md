---
title: Find anything
description: Search all of Vocator from one place, and go straight to a contact, a campaign or a setting.
sidebar:
  order: 2
---

**Find anything** at the top of every screen searches all of Vocator at once. You can also press **⌘K**, or **Ctrl K** on
Windows and Linux. On a phone, it is at the top of **Menu**.

It is empty each time you open it, and then shows the main screens and what you can start.

## What it finds

| Kind                                                     | What it searches in                                                                    |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Contacts                                                 | Name, email address, phone, external ID, ID and [searchable fields](contact-fields.md) |
| Segments, campaigns, forms, categories and scores        | Name                                                                                   |
| Emails                                                   | Name and subject, and the name of a [broadcast](emails.md#send-it-to-segments)         |
| Landing pages                                            | Name and address                                                                       |
| Users                                                    | Name and email address                                                                 |
| Themes, contact fields, imports, roles, apps and plugins | Name                                                                                   |
| Screens and settings                                     | Name, in your own language                                                             |

[Plugins](../plugins/search.md) can add more. It does not search in the text of emails and pages, form entries, notes,
timelines or the activity log, and it leaves out what is in the [bin](bin.md).

You only find what your [role](roles.md) lets you see. When you may only see your own contacts, you only find those.

## How it searches

- Results come from the second letter on.
- Every word has to be there, in any order. From three letters on, a word can be anywhere in a name. Two letters have to be
  the start of a word.
- Capitals and accents make no difference, so `zoe` finds Zoë.
- Spaces in a phone number make no difference. `06 12` also finds `+31 6 12` when the Netherlands is the
  [default country](../install/settings.md).
- It does not correct typing mistakes.

An exact email address or ID comes first, and then names that start with what you typed. You see the best five of each kind.
When there are more contacts, **All contacts with "jan"** opens the list with that search.

## Start something new

Type what you want to make, with its name behind it: `new campaign Open day`. The form opens with the name filled in, and
nothing is made before you save it.

## With the keyboard

| Key                           | What it does                |
| ----------------------------- | --------------------------- |
| **⌘K** or **Ctrl K**          | Opens and closes the search |
| **↑** and **↓**               | Choose a result             |
| **Enter**                     | Opens it                    |
| **⌘ Enter** or **Ctrl Enter** | Opens it in a new tab       |
| **Escape**                    | Goes back to where you were |

While you type a text in an email or a page, ⌘K makes a link. The button at the top still opens the search.

## What Vocator remembers

Nothing. What you search for is not in the log of the server, the activity log or your browser. Only when you open the whole
list, the search is in the address of that page, as with the search above the list.
