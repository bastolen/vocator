---
title: Read other parts
description: Emails, patterns, themes, landing pages, files, imports and the activity log.
sidebar:
  order: 9
---

An app can read these parts, and not change them.

## Emails, patterns and themes

`GET /emails` gives the [emails](../use/emails.md) that people made. `GET /emails/{id}/content` gives one as finished HTML and as plain text, for
example to show it on a website or to keep it in an archive:

```bash
curl "https://vocator.example.com/api/v1/emails/0199f200-1a2b-7c3d-8e4f-5a6b7c8d9e0f/content?version=0199f201-7b1c-7d2e-9f30-1a2b3c4d5e6f" \
  --header "Authorization: Bearer $VOCATOR_KEY"
```

`version` is the ID of a published version, which `GET /emails/{id}` gives. Without it, you get the draft as it is now. The email
is not about one person, so in the place of a contact field is the text that people chose for when it is empty.

[Patterns](../use/patterns.md) need the permission to view patterns. [Themes](../use/themes.md) go with the permission to view emails.

## Landing pages

`GET /pages` gives the [landing pages](../use/pages.md) with their title, address and status, for example to link to them from
another website. With `status=published` you only get the ones that visitors can open:

```bash
curl "https://vocator.example.com/api/v1/pages?status=published" \
  --header "Authorization: Bearer $VOCATOR_KEY"
```

`url` is the full address, and is empty for a page that is not published. The title of a published page is the one that visitors
see, also when the draft has a newer one. This needs the permission to view landing pages. An app that you made earlier does not
have it, so switch it on there first.

## Library

`GET /files` gives the pictures and PDFs in the [library](../use/library.md), and `GET /files/{id}` gives one. With `type=pdf` you only get PDFs:

```bash
curl "https://vocator.example.com/api/v1/files?type=pdf" \
  --header "Authorization: Bearer $VOCATOR_KEY"
```

`url` is where everyone can open the file. `hidden` says whether that [address is hidden](../use/library.md#hide-the-address). An app sees those files
too, so be careful where it puts such an address. The address changes when someone hides or shows it, so ask for the file again when it
stops working.

What is in the bin is not in the list, and gives "not found". This needs the permission **See files through the API**. An app that you
made earlier does not have it, so switch it on there first.

## Imports

`GET /imports` gives the [imports](../use/import.md) of contacts: whether they are done, how many contacts they added and changed,
and why rows were skipped. What was in those rows is only in Vocator. An app that may view contacts can read this.

## Activity log

`GET /activity` gives what people and apps did, for example to keep it longer in another system than
[Vocator does](../use/activity.md#how-long-entries-stay). Choose a `user`, a `kind`, or a time with `since` and `until`.

The entries have IP addresses, names and email addresses. So only give this permission to an app that needs it.
