---
title: Patterns
description: Use the same part of emails and landing pages more than once, and change it in one place.
sidebar:
  order: 7
---

A pattern is a part of an email or a [landing page](pages.md) that you use more than once, such as a header, a product or a footer.
There are two kinds:

|                             | Normal                                       | Synced                                    |
| --------------------------- | -------------------------------------------- | ----------------------------------------- |
| What an email gets          | Its own blocks, which you change as you like | One block that is the same in every email |
| When you change the pattern | Emails stay as they are                      | Every email that has it changes too       |
| Good for                    | A layout that you fill in each time          | The address of your company               |

Everything on this page about emails is the same for landing pages, unless it says something else.

What you can do with patterns depends on your [role](roles.md).

## Create a pattern

In the menu under **Content**, choose **Patterns** and then **New pattern**. Give it a name, and turn on
**Synced** if it has to stay the same everywhere. You then fill it in with the same editor as an email. You can insert it in emails after
you [publish](#publish-a-pattern) it for the first time.

A pattern can have a category, such as Headers or Footers. In the editor, patterns with the same category are
together. Choose one that you have already, or **New category**.

You can also make one of blocks that are in an email already:

1. Select one or more blocks in an [email](emails.md).
2. Choose **Create pattern** in the toolbar. For one block, it is under **Move**.
3. Give it a name, and turn on **Synced** if it has to stay the same everywhere.

The blocks of a synced pattern become one block in your email. With a normal pattern, nothing changes there.

You cannot turn on **Synced** for blocks that are in a group or in columns, or when there is a synced pattern
between them. The blocks also have to be finished, because emails show a synced pattern right away.

### Select several blocks

The blocks are always next to each other. If you start in a group and end outside it, you select the whole
group.

- **Mouse**: click the first block, and then the last one while you hold Shift.
- **Keyboard**: go to a block and press Shift with up or down. Escape stops it.

You can also delete the selected blocks together.

## Insert a pattern

You find your patterns at the side of the editor, under **Patterns**. Drag one to its place, or choose it to add
it after the selected block. **Search** finds blocks and patterns by their name or category while you type, and
the tabs show how many there are of each. In every menu that adds a block, you can also choose **Insert a
pattern**.

All blocks of a pattern stay together. If one of them cannot be in the group or column where you are, they all
come after it. A synced pattern is never in a group or in columns.

You cannot write in a synced pattern in an email. Its toolbar has:

- **Edit pattern**: goes to the pattern itself.
- **Detach**: puts normal blocks in its place, so you can change them in this email only.

A pattern takes the colors and fonts of the email that it is in.

You only see patterns that fit. One with a **Menu** is not in the list of an email. One with a merge tag that
[only works in emails](pages.md#personal-pages) is not in the list of a landing page.

### Patterns of a theme or a plugin

A [theme](themes.md) and a plugin can bring patterns too. They are in the same list, with **From** and the name under
them. You see those of a theme in emails that have the theme. You insert them like a normal pattern, and
cannot change the pattern itself. To make your own version, insert it, change it and choose **Create pattern**.

## Change a pattern

Under **Content**, **Patterns** in the menu you see all patterns, with the number of emails and landing pages that use a synced one. Choose a
pattern to change it in the same editor as an email. The menu with the three dots has **Name and
category** and **Delete**.

Vocator does not know which emails have the blocks of a normal pattern, because each email has its own copy.

### Publish a pattern

A pattern has a draft and a live version. What you change is saved in the draft, and becomes the live version when
you choose **Publish**.

- **Normal**: people insert the live version. Emails that already have the pattern never change.
- **Synced**: all emails show the live version, so they change when you publish. Vocator first shows which
  published emails and landing pages change. You also need permission to edit emails for this, and to edit landing
  pages when one of those changes.

To change only a wrong link, also in emails that were sent already, use [**Fix link**](emails.md#in-a-synced-pattern) in
the results of an email.

After you publish a synced pattern:

- Every published email with this pattern has the new one. Only the pattern changes. The email keeps its version
  number.
- Every published landing page with it changes right away, for everyone who opens it.
- What someone changed in the draft of an email does not go along.
- Drafts show the new pattern too.
- An email that you switched to [code](emails.md#edit-code) keeps the pattern as it was then.

Choose **Live** above the pattern to see that version. With **Discard draft**, the pattern is the same as
the live version again, and you lose what you changed since you published it. Vocator does not keep older
versions of a pattern.

A synced pattern cannot have another synced pattern in it. A normal one can.

## Delete a pattern

Before you delete a synced pattern, Vocator shows which emails, landing pages, templates and other patterns have it. They keep
the content as normal blocks, also in published versions.

For 30 days you can restore a pattern from the [bin](bin.md#patterns-and-themes). What had a synced pattern then follows it again.
