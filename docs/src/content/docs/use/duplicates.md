---
title: Duplicates
description: Find contacts that are the same person, merge them, and decide how Vocator sees that.
sidebar:
  order: 3
---

The same person can end up in Vocator twice, for example with a second email address. Vocator looks for those
contacts, and shows them as possible duplicates.

## Possible duplicates

Choose **Possible duplicates** under **Contacts**. Every pair says why it is there, such as **Same: Phone**. The page
of a contact also shows who may be the same person.

You only see a pair when your [role](roles.md) lets you see both contacts. When two contacts match because of a
[sensitive field](contact-fields.md#required-unique-searchable-and-sensitive), you only see that when you may see
sensitive fields.

A pair can also come from a form. When someone fills in the email address or external ID of another contact, that contact
keeps it, and Vocator shows both here. See [which contact gets the answers](form-entries.md#which-contact-gets-the-answers).

**They are different** takes a pair out of the list, and it does not come back. You need to be allowed to edit both.

## Merge two contacts

Vocator never merges contacts by itself. Someone looks at both and chooses what stays:

1. Choose **Merge** at a pair under **Possible duplicates**.
2. Choose the value that stays for each field where the two are different. The values of the contact that changed last
   are chosen already. **Choose all** takes everything of one of the two.
3. Choose **Merge contacts**, and confirm it.

With an [anonymous contact](contacts.md#anonymous-contacts), open its page and choose **Merge with a contact** in the menu
with the three dots. The other contact always stays then.

Merging cannot be undone. Your [role](roles.md) has to let you edit and delete both contacts.

| What                              | After merging                                                                                                                                                                             |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A field that only one of them has | Stays                                                                                                                                                                                     |
| Tags, timeline and notes          | Those of both stay                                                                                                                                                                        |
| [Segments](segments.md)           | The contact is in those of both, until the next update looks at the rules. What someone added or removed by hand stays that way. When one was added and the other removed, removed counts |
| [Scores](scores.md)               | The points of both are added up, also in the graph. When one of the two is left out of scores, the contact is too                                                                         |
| Details that you did not choose   | Only in the timeline. Of a sensitive field, the timeline only says that it changed                                                                                                        |
| Links to the old contact          | Open the contact that stayed                                                                                                                                                              |
| The old external ID               | Still means this contact, because the other system may keep sending it. Nobody else can get it                                                                                            |
| The old email address             | Means nobody any more. New details with that address add a new contact                                                                                                                    |

When both have another value in a [sensitive field](contact-fields.md#required-unique-searchable-and-sensitive) that you
cannot see, ask a colleague who can see it to merge them.

## How Vocator compares

It looks at these, in this order. The first one that matches counts:

1. The external ID.
2. Contact fields that are **Unique**.
3. The email address.
4. Your own rules, from top to bottom.

Two contacts that each have an external ID of their own are never the same person for the unique fields and the email
address. A family can share one email address that way.

A value that more than 20 other contacts have too says nothing about who someone is, such as 000 as a phone number.
Vocator does not show those contacts.

## Rules

You find them in **Settings**, under **Contacts**, on the tab **Duplicate rules**. A new Vocator has two: the same phone number, and the same first name,
last name and birthdate. They are fuzzy, and both only show a possible duplicate.

1. Choose **New rule**.
2. Choose one or more fields. All of them have to match.
3. Choose for each text field how to compare it.
4. Choose what happens when new details match a contact.
5. Look under **With the contacts you have now** at how many contacts match, with some examples.
6. Choose **Add rule**.

Vocator then compares the contacts that you have already. With more than 500 contacts, the command
[`duplicate:find`](../install/commands.md#find-duplicates) on the server does that. The rule says **Waiting** until the
command runs, and then **Checking contacts** until it is done.

Change the order in the menu with the three dots.

### Exact or fuzzy

**Exact** means that every character is the same, also capitals and spaces. A phone number has to be written in the
same way too. Only the email address never looks at capitals, because Vocator keeps every address in small letters.

**Fuzzy** looks at less:

| Field        | What does not matter                      | The same                        |
| ------------ | ----------------------------------------- | ------------------------------- |
| Text         | Capitals, accents, spaces and punctuation | José-María and jose maria       |
| Phone number | The way of writing                        | 06 5550 1234 and +31 6 55501234 |

A typing mistake, an initial or a short form is something else: Jon is not John, and J. is not John.

For a phone number, Vocator makes the international format of both. A number without a country code gets the one of
the **Country** of the contact. Without a country there, it gets the
default country of this Vocator. Choose that under **Settings**, then **General**, or set `DEFAULT_COUNTRY` in
[`.env`](../install/settings.md). After a change, Vocator goes through all contacts again. A number that does not exist only
matches when it is written in the same way.

Fields that are not text, such as a date, are always exact. [Plugins](../plugins/contacts.md#add-a-way-to-compare) can
add more ways to compare.

An empty field does not match another empty field. Turn on **Two empty fields also match** if it should. At least one
field of the rule always has to be filled in.

### What happens with a match

| Choice                                   | What Vocator does                                         |
| ---------------------------------------- | --------------------------------------------------------- |
| **Add and show as a possible duplicate** | Adds a new contact, and shows both in the list            |
| **Update the existing contact**          | Puts the new details in the contact that is there already |

This is about details that come from another system, through a plugin. Whoever fills in a contact by hand gets a
warning, and decides.

A rule with a fuzzy field always adds a contact, because two different people can have the same details. When new details match
more than one contact, Vocator does not guess: it adds a contact and shows all of them.
