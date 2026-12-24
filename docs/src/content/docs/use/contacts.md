---
title: Contacts
description: Keep the people you know in one place, with their details, tags and owner.
sidebar:
  order: 3
---

A contact is a person that you know. Choose **Contacts** in the menu to see them all. What you can do
there depends on your [role](roles.md).

## Add a contact

Choose **New contact**. A contact needs an email address or an external ID. The rest you can leave empty.

The form has an address of its own, `/auth/contacts/new`, so you can bookmark it or send it to a colleague. When you
close it, you are back in the list as it was. Vocator asks first when you typed something.

| Field | What it is for |
| --- | --- |
| **First name** and **Last name** | How the person is called |
| **Email** | Vocator saves it in small letters |
| **Phone** | You can write it as you like. Searching also works without the spaces |
| **External ID** | The number or code of the person in another system, such as a customer number |

Below these are the [contact fields](contact-fields.md) that your team added.

### Two people with one email address

Two contacts can only have the same email address when each of them has its own external ID, such as a parent
and a child with one address between them. No two contacts can have the same external ID.

### Someone who may be there already

When you save a contact that looks like another one, Vocator first shows who that is. Choose a name to open that
contact in a new tab, or **Save anyway** when it is someone else, or when you are not sure. Both are then in the
list of [possible duplicates](duplicates.md).

## Find a contact

Type a part of a name, email address, phone number or external ID in the search field. It also looks in
[contact fields](contact-fields.md) that are searchable. With more words, a
contact needs all of them, in any order.

- The contact who did something last is first. Contacts without any activity come after them, with the
  newest first. Choose **Name**, **Last activity** or **Added** above the list to
  change the order.
- **Columns** decides what you see of each contact. Vocator remembers it for you, and nobody else sees the
  change.

### Last activity

**Last activity** is when a contact last did something themselves. When you or a colleague changes a contact, that
does not count. Until there is something, it says **No activity yet**.

Vocator does not record what contacts do yet. For now, only [plugins](../plugins/contacts.md) can report it.
The page of a contact has the whole date and time.

### Share a list

The address in your browser has what you searched for, the order, the page and whether you see anonymous
visitors. Copy it to send the list to a colleague. They see the same list, but only the contacts that their
role lets them see.

Columns are in the address after you change them in the list, until they are the usual ones again. Without
columns in the address, your colleague sees the ones they chose themselves. Opening a link never changes those.

What you searched for is part of that address, and stays in the history of your browser. Your browser does not
send it to the server as an address, so it is not in a log there. Still, think about who you send it to
when it is a name or an email address.

### Anonymous visitors

An anonymous visitor is someone without an email address or an external ID. You do not see them until you
turn on **Show anonymous visitors**. That choice is only there when there are any. To add a name or
other details, also fill in one of the two. Then they become a normal contact.

The number next to the title counts the people in the list, so it follows this choice and what you search for.

## Change a contact

Choose a contact to open its page. **Edit** changes the details. Tags and the owner are saved as soon as you
change them.

- **Tags** are short words to group people, such as Student. While you type, you see the tags that you
  use already. Press Enter to add one.
- **Owner** is the colleague who looks after the contact. A role can be limited to someone's own contacts, and
  then the owner decides who sees it.

## Delete a contact

Choose **Delete contact** in the menu with the three dots. Vocator deletes everything about the person, and you
cannot undo it. The [activity log](activity.md) only says that you deleted a contact, not who it was.
A [backup](../install/upgrade.md) that you made before still has the person in it.
