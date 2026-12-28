---
title: Campaigns
description: Put emails and waits in the right order, for after someone sends a form.
sidebar:
  order: 5
---

A campaign is a row of steps that starts with something a contact does, such as sending a form. You find campaigns in the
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

**List** at the top shows the same steps under each other. On a phone, a campaign opens like this.

## Rename, duplicate and delete

These are in the menu of a campaign. For a copy you choose again what starts it.

When you delete an email, a form or a contact field, Vocator first says which campaigns use it. The step stays in the
campaign, and gets a mark.

## Keyboard

| Keys | What they do |
| --- | --- |
| Arrow keys | Go to another step |
| **Home**, **End** | Go to the start or the last step |
| **Enter** | Change the step |
| **Escape** | Go back from the settings to the step |
| **Alt** + an arrow key | Move the step |
| **Tab** | Go to the plus after the step |
| **Delete** | Remove the step |
| **Ctrl** + **C**, **Ctrl** + **V** | Copy the step, and paste it after the selected one |
| **Ctrl** + **D** | Duplicate the step |
| **Ctrl** + **Z**, **Ctrl** + **Shift** + **Z** | Undo and redo |

On a Mac, use **⌘** for **Ctrl** and **⌥** for **Alt**.
