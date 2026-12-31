---
title: Contact fields
description: Decide what else you want to know about contacts, such as a favorite course.
sidebar:
  order: 4
---

Every contact has a name, email address, phone number and external ID. For everything else you add contact
fields, under **Settings**, then **Contacts**. Vocator starts with **City**, **Country**, **Language**,
**Birthdate** and **Time zone**. You can change or delete those too.

## Add a field

An [app](../api/fields.md) with the permissions for it can add and change fields too.

Choose **New field**.

| Setting         | What it is for                                                                                                                         |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| **Title**       | What people see. You can always change it                                                                                              |
| **Name**        | For emails, imports and other systems, such as `favorite_course`. Vocator suggests one                                                 |
| **Type**        | What you can fill in, such as a text, a number, a date or a choice. [Plugins](../plugins/contacts.md#add-a-type-of-field) can add more |
| **Description** | Shows below the field when someone fills it in                                                                                         |
| **Group**       | The tab with this field on the page of a contact. You see it when there is more than one [group](#groups)                              |

You cannot change the name and the type after saving. For another type, make a new field.

A number can have a lowest and a highest value, and a text a maximum length.

### Options

A field with one choice or several choices has options. Each has a **label**, which people read, and a **value**,
which is the code for other systems. For example, the label is Netherlands and the value is NL.

When you remove an option, you choose what comes in its place for the contacts that have it. To merge two options,
remove one and replace it with the other. When you change a value, the contacts get the new one. Other systems may
still use the old one.

You cannot remove an option, or change its value, while a [segment](segments.md) has a rule about it. You can always
change the label.

### Required, unique, searchable and sensitive

- **Required** counts for new contacts, and when someone changes this field. Existing contacts without a value stay
  as they are.
- **Unique** is for something like a customer number. It helps to find [duplicates](duplicates.md). When someone fills in
  a value that another contact has, they get a warning and can still save it.
- **Searchable** lets the search field above the list of contacts look in this field.
- **Sensitive** is for something like health, religion or origin. Only people whose [role](roles.md) has **See sensitive
  fields** see the value. Others see that the field exists. A sensitive field is never searchable.

## Groups

Each group is a tab on the page of a contact and in its form. For example, put everything about courses in **Course
details** and everything about invoices in **Billing**. The groups are the same for everyone. With one group there are
no tabs, and a group without fields does not show there.

- To add one, choose **New group** and fill in a name.
- To give a group another name or to delete it, open the menu with the three dots next to its name. When you delete a
  group, its fields move to the first group and keep their values. You cannot delete the only group.

## Move fields and groups

Drag a field or a group by the six dots in front of it. A field can also go to another group. This works for the
fields that every contact has too, such as **First name** and **Email**. You cannot change or delete those.

With the keyboard, go to the six dots and press Enter. Move with the arrow keys, and press Enter to save or Escape to
cancel. You can also choose **Move up**, **Move down** or **Move to group** in the menu with the three dots.

## Use a field in an email

Each field is in the list of [merge tags](emails.md#merge-tags) in the editor. In the text it has its name,
such as `{{contact:favorite_course}}`.

## Use a field in a segment

Every field can be in the rules of a [segment](segments.md).

## Delete a field

You cannot delete a field while an email, a [pattern](patterns.md), a [form](forms.md), a [segment](segments.md), a
[duplicate rule](duplicates.md#rules) or a live [campaign](campaigns.md) uses it. Vocator shows which emails, patterns, forms and segments,
with a link to each. The draft and the newest version of an email both count, so take the field out and publish the email again. Older
versions do not count.

You first see how many contacts have the field filled in. After you delete it, nobody sees it any more. For 30 days
you can **Restore** it with all its values, under **Deleted fields** or in the [bin](bin.md). After that, the command
[`cleanup:run`](../install/commands.md#clean-up) on the server erases the values. With
**Erase now** that happens at once, and you cannot undo it.

Until the values are erased, you cannot use the name for another field.
