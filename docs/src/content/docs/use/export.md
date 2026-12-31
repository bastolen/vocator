---
title: Export contacts
description: Download contacts as a file, for a spreadsheet or another system.
sidebar:
  order: 3
---

You can download [contacts](contacts.md) as a CSV file, which every spreadsheet can open. Your [role](roles.md) needs
**Export** for that.

## Choose who is in it

- **The list**: open the menu with the three dots above the list of contacts, and choose **Export**. The file has
  everyone in the list, so also who is on the other pages. With a [filter](contacts.md#filter) or a search, that is
  everyone who matches.
- **Some contacts**: select them in the list, and choose **Export** at the bottom.
- **A segment**: open the [segment](segments.md), and choose **Export** under **People**. It has the people who were in
  it after its last update.

You first see how many contacts it is. That can be fewer than you see, when your role only lets you export your own
contacts.

## Choose the columns

The file starts with the names, the email address, the Vocator ID and the columns that you see in the list. Under
**Columns** you choose others, or all of them.

- **Vocator ID** is the ID that Vocator gave the contact, and it never changes.
- **Sensitive** [fields](contact-fields.md) are only there when your role lets you see them, and only go along when
  you choose them yourself.
- For **fields with options**, you choose the labels that people read, the values for other systems, or both. The values
  then get a column of their own.
- A [score](scores.md) has a column for the points and one for the level, if your role lets you see scores. They are empty for
  people without scores.
- **Unsubscribed** and **Do not contact** have the moment since when, and both have a column for the reason. An
  [import](import.md#who-does-not-want-emails) can read them again.

Choose **Download**. Vocator asks for your password when you did not give it in the last 15 minutes. Keep the window open
until the file is ready. When you close it, the download stops, and there is no file.

Vocator does not keep a copy of the file. Think about where you save it and who you give it to, because it has personal
details.

## What the file looks like

- The first line has the names of the columns, in the language you use Vocator in.
- There is a comma between the columns, and the text is UTF-8. When your spreadsheet puts everything in one column,
  import the file there instead of opening it, and choose the comma.
- A date is written as 2026-12-31. A moment also has the time, in the [time zone](segments.md#time-zone) of Vocator, such
  as 2026-12-31T20:00:00+01:00.
- A number has a point for the decimals, such as 12.5.
- Several tags or options have a semicolon between them.
- A text that a spreadsheet would run as a formula, such as =1+1, gets a ' in front. Numbers and phone numbers stay as
  they are.

A [plugin](../plugins/contacts.md#add-an-export-format) can add other kinds of files. You then choose one under **Kind
of file**. Sensitive fields never go to a plugin.

## Who exported what

The [timeline](contacts.md#timeline-and-notes) of each contact says who exported it, and how many contacts were in the
file. The [activity log](activity.md) also says who exported contacts and how many, but not which. When someone stops a
download halfway, the log has the number that they asked for.
