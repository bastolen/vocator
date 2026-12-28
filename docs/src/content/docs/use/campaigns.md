---
title: Campaigns
description: Send the right emails after someone sends a form, with waits and different paths.
sidebar:
  order: 5
---

A campaign is a row of steps, with a path for each kind of person when you want. It starts with something a
contact does, such as sending a form. You find campaigns in the
menu, when your [role](roles.md) may see them.

:::note
You can build and check campaigns now. They cannot go live yet, so nobody gets an email from one.
:::

## Make a campaign

Choose **New campaign**, write a name and choose the [form](forms.md) that starts it. You can also choose the form later.
Only people who work in Vocator see the name.

Everything you change is saved in the draft. When someone else changed the same campaign, you choose which one to keep.

## Add steps

At the bottom left of the canvas are the steps that you can add. Drag one to its place, and a line shows where it lands.
You can also:

- choose the plus at the end, or the one that shows when you point at a line
- click a step at the bottom left, which adds it after the selected step or at the end

You never have to line up anything, because Vocator places the steps itself.

| Step | What it does |
| --- | --- |
| **Email** | Sends an [email](emails.md) that is published |
| **Wait** | Waits for a while, until a date, or until a number of days before or after a date |
| **Split on data** | Chooses a path by the answers of the form or by what Vocator knows about the contact |
| **Split at random** | Divides people over paths by percentages |
| **Leave campaign** | Ends the campaign for this person |

[Plugins](../plugins/campaign-steps.md) can add more.

Click a step to change it. Without a name of its own, a step is called after what it does. To move a step, drag it to
another place. In the menu next to **Done** you can move, duplicate or copy it. A copied step can be pasted in another
campaign too, with the menu of a plus.

**Undo** and **Redo** at the top work for every change.

### Email

Choose an email, or make one with **New email**. When you open the email from the campaign, the list of
[merge tags](emails.md#merge-tags) also has the answers of the form, such as `{{entry:course}}`.

### Wait

- **For a while**: minutes, hours, days, weeks or months. From a day on, you can choose the time of the day.
- **Until a date**: a date and a time.
- **Until a date of the form or contact**: a number of days before or after a date in the form or in a
  [contact field](contact-fields.md). With 0 days, it is the day itself. Switch on **Every year** for a birthday.

### Split on data

Each path has rules that say who takes it, such as a course start date in the next 30 days. They work like the rules of a
[segment](segments.md), and can be about the answers of the form, a contact field, a tag, the owner or a segment. Choose
**Choose who** to write them.

Someone takes the first path that fits, from the top. Whoever fits none of them, or has nothing filled in, takes the last
one. With one path and the last one, they are called **Yes** and **No** until you give them a name. You can add up to ten.

Vocator looks at the contact at the moment that this person comes at the split, not when the campaign started. When the
split has a time under **When**, it looks at that later moment. The answers of the form do not change.

Everyone who may edit campaigns can use a sensitive field in a rule. They do not see what is in it.

### Split at random

Give each path a percentage. Together they have to be 100%. **Divide evenly** makes them all the same again.

### Leave campaign

This person leaves the campaign, and nothing more happens. Nobody gets a step that comes after it on the same path, so
that step gets a mark.

## Paths

After a split, each path has steps of its own. Nothing comes after a split on the same line. When you put a split between
two steps, the steps after it go on on its first path.

A path can go on at a step of another path. Choose the plus at its end and then **Go on at another step**. From there,
everyone gets the same steps, and the canvas shows a dashed line. A path cannot go back to an earlier step.

When you remove a split, the steps on its paths go away too. When only one path has steps, those stay. A path that you
remove in the settings takes its steps along. **Undo** brings everything back.

## When a step happens

A step happens right after the one before it. Under **When** you can choose another moment: after a while, or at a date
and time.

With **Only on certain days and hours**, a step waits for the next moment that fits, such as Monday to Friday from 09:00
to 17:00. The canvas shows it at the step.

All times are in the [time zone](segments.md#time-zone) of Vocator.

## What starts it

The first step on the canvas is the form. Select it to choose another form, and to see its answers. When the other form
does not have an answer that a step waits for, that step gets a mark.

The answers stay as they were when this person sent the form, also when the contact changes after that.

## Check

Choose **Check** to see what is missing, such as an email that is not published yet. Each line brings you to its step.

## As a list

**List** at the top shows the same steps under each other, with the steps of a path further in. On a phone, a campaign opens like this.

## Rename, duplicate and delete

These are in the menu of a campaign. For a copy you choose again what starts it.

When you delete an email, a form, a segment or a contact field, Vocator first says which campaigns use it. The step stays in the
campaign, and gets a mark.

## Keyboard

| Keys | What they do |
| --- | --- |
| Arrow keys | Go to another step. On the canvas, up and down go to the path above or below |
| **Home**, **End** | Go to the start or the last step |
| **Enter** | Change the step |
| **Escape** | Go back from the settings to the step |
| **Alt** + an arrow key | Move the step, also to another path |
| **Tab** | Go to the plus after the step |
| **Delete** | Remove the step |
| **Ctrl** + **C**, **Ctrl** + **V** | Copy the step, and paste it after the selected one |
| **Ctrl** + **D** | Duplicate the step |
| **Ctrl** + **Z**, **Ctrl** + **Shift** + **Z** | Undo and redo |

On a Mac, use **⌘** for **Ctrl** and **⌥** for **Alt**.
