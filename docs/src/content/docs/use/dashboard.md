---
title: Dashboard
description: See what needs your attention and what is new, on the first page of Vocator.
sidebar:
  order: 2
---

The dashboard is the first page after you sign in, and the first item in the menu. It shows what you may see, so the
dashboard of a colleague with another [role](roles.md) can look different.

## New contacts

At the top are the new contacts of the last 30 days. A dot is one contact. When there are many, a dot is a group of
contacts, and the text above the graph says how many. A day with at least one new contact always has a dot.

[Imports](import.md) are not in the dots, because one file can hold more people than everything else together. A dashed
line shows the day of an import, with the number of contacts it added. When there is no room for the words of an
import, only the line is there. If you may see emails, a line also shows the day of a
[broadcast](emails.md#send-it-to-segments), with how many emails it sent.

**Show the numbers** has the same in a table, with all imports.

Vocator keeps which import a contact came from since the version with the dashboard. Someone who may only see their own
contacts sees only those in the graph, and no imports.

## The parts

| Part                 | What it shows                                                                                                                          | Who sees it                              |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| **Needs attention**  | What does not go well, see below                                                                                                       | Everyone who may see one of those things |
| **Segments**         | The [segments](segments.md) with the most people, and how many people joined or left in 30 days                                        | People who may see segments              |
| **Live campaigns**   | The [campaigns](campaigns.md#see-the-results) with the most runs in progress, and how many started in 30 days                          | People who may see campaigns             |
| **Page views**       | How often people opened your [websites](website-tracking.md) and [landing pages](pages.md#views) in 30 days, and the most viewed pages | People who may see landing pages         |
| **Recent imports**   | The last [imports](import.md) and what came of them                                                                                    | People who may edit contacts             |
| **New form entries** | The last [entries](form-entries.md) of all forms, with the contact when you may see that contact. Suspected spam is not in it          | People who may see form entries          |
| **Recent activity**  | The last entries of the [activity log](activity.md), without IP addresses                                                              | People who may see the activity log      |

Each part shows at most five rows. The link under it opens the page with everything. A [plugin](../plugins/dashboard.md)
can add its own parts. You can [arrange](#arrange-your-dashboard) them.

Under **Needs attention** are:

- [commands](../install/commands.md) that failed or never ran, for people who may see the general settings
- imports of the last seven days that stopped before the end
- forms with [entries](form-entries.md#what-happened-with-an-entry) of the last seven days where something went wrong
- [broadcasts](emails.md#send-it-to-segments) that are paused, for people who may see emails
- published [emails](emails.md) that miss a merge tag, a block or a [file](library.md) that they need, for people who may see emails
- [segments](segments.md), published [forms](forms.md) and [landing pages](pages.md), and live [campaigns](campaigns.md) that need
  something that is gone, for people who may see them
- [campaigns](campaigns.md#when-something-goes-wrong) that paused by themselves, or where people stay at a step that does not work
- [possible duplicates](duplicates.md) that wait for someone to compare them

It says so when nothing needs your attention.

## Arrange your dashboard

Choose **Arrange** to change which parts you see and where. Only you see these changes. The graph with new contacts
always stays at the top.

- **Move a part** by dragging the six dots before its title, also to the other column. With the keyboard, press
  <kbd>Enter</kbd> on the six dots, move the part with the arrow keys and press <kbd>Enter</kbd> again.
  <kbd>Escape</kbd> puts it back. The menu with the three dots has **Move up**, **Move down** and **Move to the other
  column**.
- **Remove** takes a part off your dashboard. You can add it again later.
- **Add a part** shows what you can add, with a line about each part.
- **Back to default** undoes everything you arranged.

Vocator saves each change right away. **Done** goes back to the usual dashboard. On a phone the parts are under each
other: first those of the left column, and then those of the right column.

When you never arranged anything, a new part of Vocator or of a plugin shows up by itself. After that, you find it under
**Add a part** with the label **New**. A part that you may not see any more, or of a plugin that is off, comes back in
the same place when that changes.

## How new the numbers are

Vocator keeps the numbers for five minutes, so the dashboard also opens fast with millions of contacts. Each part says
when it was updated. When its numbers are older than that, you see them right away, and Vocator updates them while you
look.

Choose the round arrows next to a part to update only that part now. A page that stays open does not update by itself,
but it does when you come back to it after more than five minutes.

When updating a part takes longer than ten seconds or goes wrong, the last numbers stay, with a line that says so.
Choose **Try again** to update them once more.
