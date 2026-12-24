---
title: Contact fields
description: Decide what else you want to know about contacts, such as a favorite course.
sidebar:
  order: 4
---

Every contact has a name, email address, phone number and external ID. For everything else you add contact
fields, under **Settings**, then **Contact fields**. Vocator starts with **City**, **Country**, **Language** and
**Birthdate**. You can change or delete those too.

## Add a field

Choose **New field**.

| Setting | What it is for |
| --- | --- |
| **Title** | What people see. You can always change it |
| **Name** | For emails, imports and other systems, such as `favorite_course`. Vocator suggests one |
| **Type** | What you can fill in, such as a text, a number, a date or a choice. [Plugins](../plugins/contacts.md#add-a-type-of-field) can add more |
| **Description** | Shows below the field when someone fills it in |
| **Group** | A heading on the page of a contact. Fields with the same group are together |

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

## Change the order

Choose **Move up** or **Move down** in the menu with the three dots. The form and the page of a contact have the same
order.

## Use a field in an email

Each field is in the list of [personal fields](emails.md#personal-fields) in the editor. In the text it has its name,
such as `{{contact:favorite_course}}`.

## Use a field in a segment

Every field can be in the rules of a [segment](segments.md).

## Delete a field

You cannot delete a field while an email, a [pattern](patterns.md) or a [segment](segments.md) uses it. Vocator shows
which ones, with a link to each. The draft and the newest version of an email both count, so take the field out and publish the email again. Older
versions do not count.

You first see how many contacts have the field filled in. After you delete it, nobody sees it any more. For 30 days
you can **Restore** it with all its values, under **Deleted fields**. After that, Vocator erases the values. With
**Erase now** that happens at once, and you cannot undo it.

Until the values are erased, you cannot use the name for another field.
