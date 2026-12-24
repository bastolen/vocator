---
title: Duplicates
description: Find contacts that are the same person, and decide how Vocator sees that.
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

**They are different** takes a pair out of the list, and it does not come back. You need to be allowed to edit both.

Vocator cannot merge two contacts yet.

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

Choose **Duplicate rules** in **Settings**. A new Vocator has two: the same phone number, and the same first name,
last name and birthdate. They are fuzzy, and both only show a possible duplicate.

1. Choose **New rule**.
2. Choose one or more fields. All of them have to match.
3. Choose for each text field how to compare it.
4. Choose what happens when new details match a contact.
5. Look under **With the contacts you have now** at how many contacts match, with some examples.
6. Choose **Add rule**.

Vocator then compares the contacts that you have already. With many contacts this takes a while, and the rule says
**Checking contacts** until it is done.

Change the order in the menu with the three dots.

### Exact or fuzzy

**Exact** means that every character is the same, also capitals and spaces. A phone number has to be written in the
same way too. Only the email address never looks at capitals, because Vocator keeps every address in small letters.

**Fuzzy** looks at less:

| Field | What does not matter | The same |
| --- | --- | --- |
| Text | Capitals, accents, spaces and punctuation | José-María and jose maria |
| Phone number | The way of writing | 06 5550 1234 and +31 6 55501234 |

A typing mistake, an initial or a short form is something else: Jon is not John, and J. is not John.

For a phone number, Vocator makes the international format of both. A number without a country code gets the one of
the **Country** of the contact. Without a country there, it gets the
[default country](../install/settings.md) of this Vocator. A number that does not exist only matches when it is written
in the same way.

Fields that are not text, such as a date, are always exact. [Plugins](../plugins/contacts.md#add-a-way-to-compare) can
add more ways to compare.

An empty field does not match another empty field. Turn on **Two empty fields also match** if it should. At least one
field of the rule always has to be filled in.

### What happens with a match

| Choice | What Vocator does |
| --- | --- |
| **Add and show as a possible duplicate** | Adds a new contact, and shows both in the list |
| **Update the existing contact** | Puts the new details in the contact that is there already |

This is about details that come from another system, through a plugin. Whoever fills in a contact by hand gets a
warning, and decides.

A rule with a fuzzy field always adds a contact, because two different people can have the same details. When new details match
more than one contact, Vocator does not guess: it adds a contact and shows all of them.
