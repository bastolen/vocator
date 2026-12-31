---
title: Import contacts
description: Add people from a CSV file, or update the contacts that you have.
sidebar:
  order: 3
---

With an import you add many people at the same time, or update the contacts that you have. Open the menu with the three
dots above the list of [contacts](contacts.md), and choose **Import**. You need a [role](roles.md) that lets you edit contacts.

## Choose a file

Vocator reads CSV files. Every spreadsheet program can make one, usually with **Save as** or **Download**. It sees by
itself which sign is between the columns and how the letters are saved.

A file can have as many rows as you want, up to 10 GB and 500 columns. It goes to Vocator in pieces. Keep the page open
until the whole file is there. After that you can close it.

[Plugins](../plugins/contacts.md#add-an-import-source) can add other sources. Those are buttons below the file.

## Match the columns

Choose for each column where it goes. Below its title you see what is in the first rows. Vocator fills in the columns with
the title of a field, in English or Dutch. Check those too. What you leave out is not imported.

- New people need an email address or an external ID.
- To change contacts by their Vocator ID, [choose that for the column](#update-contacts-by-their-vocator-id).
- Choose **New field…** to make a [contact field](contact-fields.md) for a column. That needs the permission to edit
  fields.
- When a column goes to a date, choose how the dates in the file are written. Vocator looks at the first rows to guess it.
- For a dropdown, the file can have the value or the label of an option. When both fit, the value counts.
- For a field with more than one choice, put a comma or a semicolon between them.
- A date with a time needs its time zone, such as `2026-12-31T20:00:00+01:00`.

## Choose what to do

| Choice                               | What happens                                     |
| ------------------------------------ | ------------------------------------------------ |
| **New people and existing contacts** | Adds who is new and updates who is there already |
| **Only new people**                  | Skips who is there already                       |
| **Only existing contacts**           | Skips who is not there yet                       |

Vocator decides who is the same person with the external ID, the unique fields, the email address and your
[duplicate rules](duplicates.md), in that order. When it is not clear who is meant, it adds a new contact and shows it as a
possible duplicate. You can merge them afterwards.

### Update contacts by their Vocator ID

Every contact has a Vocator ID, which never changes. You see it at the top of the page of a contact. When another system
such as Salesforce keeps it in a field, export that field too and match its column to **Vocator ID**. That ID then
decides which contact is updated, and nothing else. So you can change many email addresses at the same time.

- A row with an ID that no contact has is skipped. It never becomes a new contact.
- The ID of a contact that was merged into another one means the contact that stayed.
- When two rows have the ID of the same contact, only the first one counts.
- When the external ID in the row is of another contact too, the file counts. Both contacts then have that external ID,
  and you see them under [possible duplicates](duplicates.md). This happens when two people were merged in the other
  system, for example. Until you merge them, rows with only that external ID are skipped, because it is not clear who is
  meant.
- A row without an ID is matched in the usual way.

An import never changes the Vocator ID itself.

### Empty cells and tags

An empty cell never erases anything. **Tags for everyone** gives all people in the file the same tags, next to the ones
they have.

### Who does not want emails

When people unsubscribed in another system, take that along. Choose **Unsubscribed** or **Do not contact** for a column. A
cell can say yes or no, or since when. Another column can have the reason. A reason without anything else also counts as
yes.

An import never subscribes someone again. A no or an empty cell changes nothing. When Vocator does not understand a
cell, or its date is in the future, it skips that row, so nobody gets emails by mistake.

### Add everyone to a segment

With **Add everyone to a segment**, the people in the file also join a [segment](segments.md). Choose **New segment…** to
make one. You need a role that lets you change segments.

- Everyone who is not skipped joins it, also contacts that have everything already.
- It counts as adding them by hand, so they stay in it, whatever the rules of the segment say.
- Someone who was removed from the segment by hand stays out.

The timeline of each contact says that they joined with this import. When someone deletes the segment while the import is
busy, the import stops. You can then choose another one and go on.

### Owners

When your role only lets you edit your own contacts, you become the owner of the people you add. Rows about contacts of
others are skipped.

## Check and import

**Check** goes through the whole file and changes nothing. You see how many people are new, how many contacts are
updated, and which rows are skipped and why. It is what would happen now, so it can differ a little when contacts change
before you import, or when people in the file look like each other.

Then choose **Import**. With **Stop** you can stop a large import at any moment. What was imported stays, and with
**Go on** it continues where it was.

### Large files

Vocator checks and imports a file with at most 500 rows right away. For a larger one, the command
[`import:run`](../install/commands.md#import-large-files) has to run on the server. Until then the page says **Waiting**.
After that you see how far it is. You can close the page and come back later.

### Run in background

With a large file you can also choose **Run in background**. You then skip the check. That is useful for a very large file,
because the check goes through the whole file too.

Vocator saves a few hundred rows at a time, so your colleagues can go on with their work. How fast it goes depends on your
server, the number of columns and your [duplicate rules](duplicates.md). The report says how fast it was. Two imports at the
same time take turns, so a small one does not have to wait for a large one.

When a large import is done, whoever started it gets a message in Vocator and an email. For the email, Vocator needs
[a way to send it](email.md). Both also come when the import stops by itself, for example because the person who started
it may not change contacts any more.

## Afterwards

The report says who imported which file, how many rows it has, how long it took and how fast that was. You see how many
contacts were added and updated, and a list of the skipped rows with the reason. The number of a row is the
same as in your spreadsheet. Fix them in the file and import it again. Contacts that have everything already do not change.

**See all imported contacts** opens the list with everyone that this import added or updated. The
[timeline](contacts.md#timeline-and-notes) of each contact says what changed, with the name of the
file next to it. The name leads to the import, for everyone who may change contacts.

### Possible duplicates

When people look like the same person since the import, the page shows them in a table: the row in the file, both
contacts, and what is the same. **Merge** puts the two next to each other, so you can choose what stays. You only see pairs
that this import caused. The others are under [possible duplicates](duplicates.md).

Pairs stay in the table afterwards. It says when they are merged, marked as different, or not the same any more. You only
see a pair when your role shows you both contacts.

## Import history

Below the place to choose a file are all imports, the newest first. Choose one to see its report. Whoever started an
import, or an administrator, can delete it from the history. The contacts stay as they are.

## Who can see an import

Everyone who may change contacts sees all imports, with who started them, how far they are and what happened. Only who
started an import, or an administrator, can go on with it or stop it. In the list of skipped rows, the values of
[sensitive fields](contact-fields.md) only show to people who may see those. Someone whose role does not show all contacts
sees the reasons, but not the names and values.

## What Vocator keeps

Vocator keeps the file until the import is done. When you do not finish or go on, it deletes the file after 24 hours. The
list of skipped rows goes away after 90 days, and the rest of the report stays until someone deletes it.

Some programs put a `'` before a text that starts with a sign such as `=`, so a spreadsheet does not see it as a formula.
Vocator removes it.
