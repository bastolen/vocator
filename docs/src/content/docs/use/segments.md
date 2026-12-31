---
title: Segments
description: Group people by rules, by hand, or both.
sidebar:
  order: 4
---

A segment is a group of contacts, such as everyone in the Netherlands who is not a student. Rules decide who is in
it, you add people yourself, or both. You find them under **Segments** in the menu.
Segments that belong together can go in a [category](categories.md).

Choose **New segment** and give it a name. After that, you add the rules on its page, on the tab **Rules**.

## Overview

A segment opens on its overview. To change the name or the description, choose **Edit segment** in the menu with the
three dots.

The graph shows how many people were in the segment, and how many joined and left. In a large segment the lines for
joined and left run near the bottom. Point at the graph to see the exact numbers of that moment, or use the arrow keys.
**Show the numbers** has all of them in a table.

At first the graph has a point for every hour. For a longer time that becomes a day, a week or a month. With the first
update, everyone who fits the rules joins at once.

## Rules

A rule has three parts: what it is about, what it says, and a value. For example **Country**, **is one of**,
**Netherlands**. A rule can be about:

- The name, email address, phone number and external ID
- Every [contact field](contact-fields.md)
- Tags and the owner
- When someone was added, and their last activity
- Whether someone [unsubscribed](contacts.md#unsubscribed) or is on do not contact, and the reason
- Whether Vocator [unsubscribed](contacts.md#addresses-that-do-not-work) them by itself, and why
- Other segments
- The points and the level of a [score](#scores)
- The [emails](#emails) that someone received, opened or clicked in
- The [websites](#website-visits) that someone visited, and with which device
- What a [plugin](../plugins/contacts.md#add-a-rule-for-segments) adds

Rules about dates can move along with today, such as **is in the next** 30 days. For a birthday, choose **is today, in
any year**. Someone born on 29 February has their birthday on 28 February in other years.

### Scores

Each [score](scores.md) has two rules. **Donor (points)** compares the number, such as **is more than** 100. **Donor (level)** has the
levels to choose from, such as **is one of** High.

- A rule about a level stays about that level when someone gives it another name or limit. The next
  [update](#when-people-come-in) then moves people.
- Someone who never got points has zero, so they are in the lowest level. That one also has everyone below zero.
- [Anonymous contacts](contacts.md#anonymous-contacts) and people who are [left out of
  scores](scores.md#leave-someone-out-of-scores) have no score. No rule about a score fits them, also not **is not**. Only
  when you turn a rule around with **not**, they fit.

You need a role that can see scores to make such a rule. Without it, you see that a segment has a rule about a score, but not
which one.

### Emails

With **Received an email**, **Opened an email** and **Clicked in an email**, you find people by the emails that Vocator
sent them. Such a rule says:

- **Which emails**: any email, any marketing email, any service email, or one or more emails that you choose.
- **Which link**, only for **Clicked in an email**: any link, a link from a list, or a link with a text in its address,
  such as `/courses/ceramics`. The list has the links in the newest version of the emails that you chose. Capitals make
  no difference in the text. A link that someone [fixed](emails.md#fix-a-link) counts with its old and its new address.
- **How many**: at least, at most or exactly a number of emails, or never.
- **When** it was: at any time, or in a period such as **in the last** 90 days.

For example: opened at least 3 marketing emails in the last 30 days, or never received the email Open day.

Every version of an email counts, and every way to send it: a broadcast, a campaign, a form, an app, or an email to one
person. Someone who got the same email twice received 2 emails. An email that did not go out, or that came back, does
not count, and neither does a test.

With several emails in one rule, one of them is enough. To find people who received all of them, make a rule for each
email with **and** between them.

**At most** and **never** also fit people who received nothing. To leave them out, use **Received but did not open** or
**Received but did not click**, or add the rule **Received an email** with **and**.

You can use these rules in the [filter](contacts.md) above the contacts and in [campaigns](campaigns.md) too. You need
a role that can see emails to make one. Without it, you see that a segment has a rule about emails, but not which ones.

#### Received but did nothing

**Received but did not open** and **Received but did not click** find people who got an email and did nothing with it.
They only count emails for which Vocator would know it, so opens have to count per person, or clicks have to be
followed. The period is about when the email went out. Give people some time: with **more than** 3 days ago, someone
who got the email this morning is not in it yet.

#### Opens and clicks

An open counts from the first time that someone opened the email, and a click from their first click in it. Opening an
email five times is still one email. Whoever clicked also opened it. The same clicks count as in the
[results](emails.md#clicks), so not those of programs and colleagues. A new click counts after 10 seconds.

[Opens are an estimate](emails.md#opens): some inboxes open every email by themselves, and others never tell it. For
anything important, use a rule about clicks.

What Vocator knows depends on the settings of the email:

- When opens only count in the totals or not at all, only people who clicked count for **Opened an email**, and nobody
  for **Received but did not open**.
- Without **Follow clicks**, nobody counts for **Clicked in an email** and **Received but did not click**.

You can still use the rule. It then says for which of the emails you chose this is so. You change it under
**Advanced** in the [details](emails.md#details-of-an-email) of the email, and that only counts for emails that go out
after you publish it.

### Website visits

With [website tracking](website-tracking.md), you find people by what they did on your websites and landing pages:

| Rule                                  | What you can choose                                                            | What it counts                    |
| ------------------------------------- | ------------------------------------------------------------------------------ | --------------------------------- |
| **Visited a page**                    | The address of the page: exactly, how it starts, or a part of it               | Every time that the page opened   |
| **Came from a UTM value**             | `utm_source`, `utm_medium`, `utm_campaign`, and the others                     | Visits                            |
| **Visited with a device**             | Computer, phone or tablet                                                      | Visits                            |
| **Scrolled to the bottom**            | The page                                                                       | Every time                        |
| **Clicked a link to another website** | The address of the link                                                        | Every time                        |
| **Downloaded a file**                 | The address of the file                                                        | Every time                        |
| **Searched on a website**             | What they searched for, when Vocator [stores that](website-tracking.md#events) | Every time                        |
| **Event from your website**           | The name, and one of the values that came with it                              | Every time                        |
| **Last visit to a website**           | A period, such as **was more than** 30 days ago                                | The last page that someone opened |

As with emails, you choose how many times and when. For example: visited a page that starts with `/pricing` at least 3 times
in the last 30 days.

- `/pricing` is that page on every website. `example.com/pricing` is only the one on `example.com`. You can also paste
  the whole address.
- Capitals, `www.` and a slash at the end make no difference. What comes after the `?` does not count, because Vocator does
  not store it.
- With more than one UTM value in a rule, all of them have to be in the same link.

Only visits of people who [agreed to being followed](website-tracking.md#follow-visitors) count, and only as long as
[Vocator keeps them](website-tracking.md#how-long-visits-stay). **At most** and **never** also fit people who never visited, or whom
Vocator does not follow. Anonymous contacts are never in a segment. When Vocator [recognizes](website-tracking.md#recognize-people)
one, their earlier visits count too.

You can use these rules in the filter above the contacts and in campaigns as well, such as in a split.

### Time zone

The time zone decides when a day starts, so also what **is today** means. Choose it under **Settings**, then **General**.
Without a choice it is UTC. It counts from the next update.

It can also be in [`.env`](../install/settings.md), as `TIME_ZONE`. Then you see it in Vocator, but cannot change it there.

### Not

A rule with **not** also fits people who have nothing filled in. Someone without a city is also not from Amsterdam.

### And, or, and not

The word between two rules says how they go together. Press it to change it. **Or** counts for the whole group.
**And not** only counts for the rule or group after it.

Use **Add a group** for rules that belong together, such as: lives in the Netherlands, and (has the tag Ceramics or
Life drawing). Groups can be in other groups, up to five levels deep.

## When people come in

Vocator does not count while you change rules. A command on the server finds out who fits:

```bash
docker compose exec app vocator segment:update
```

Until it runs, the rules of a new segment add nobody. The page shows when the segment was last updated, and says so
when the rules changed after that. [Commands](../install/commands.md#update-segments) explains how to run it by
itself. The install script does it every 5 minutes.

### How many people

You see how many people are in a segment, and how many of them have an email address and a phone number. It only
says that these are filled in, and nothing about whether someone wants to hear from you. A custom field for a phone
number does not count.

Vocator counts them in each update, and when you add or remove someone by hand. When an email address or a phone
number of a contact changes, the numbers follow with the next update.

Anonymous contacts are never in a segment.

## Add or remove someone by hand

On the tab **People**, choose **Add someone**, or remove someone in the menu with the three dots. You can also do it on
the page of a contact. It works right away.

The page of a contact shows its segments as tags. Point at one to see when and why someone is in it, or press it to
remove them or to go to the segment. With many segments, choose **Show all** to see the rest.

An [import](import.md#add-everyone-to-a-segment) can add everyone in a file. That counts as adding them by hand.
An [app](../api/segments.md#add-or-remove-someone) can do it too. The page of the contact then has the name of the app.

What you choose by hand stays that way, whatever the rules say. **Added by hand** and **Removed by hand** show whom that
is about. With **Leave it to the rules**, the next update decides again.

When you [merge two contacts](duplicates.md#merge-two-contacts), what someone chose by hand for either of them stays.
When one was added and the other removed, the contact stays out of the segment.

The [timeline](contacts.md#timeline-and-notes) of a contact says when they joined or left a segment, and what caused it:
the rules, an import, or the name of the colleague who did it by hand. Segments that they joined or left at about
the same moment are together in one item. Vocator does not keep a
list of who was in a segment before.

## Export a segment

On the tab **People**, choose **Export** to [download the people in the segment](export.md).

## Copy or delete a segment

Both are in the menu with the three dots. A copy has the same rules and the same
choices by hand. The people that the rules choose come in with the next update.

You cannot delete a segment while another one has a rule about it. Vocator shows which ones. Deleting a segment does
not delete contacts. For 30 days you can restore it from the [bin](bin.md#segments), with its rules and your choices by hand.

## Who sees what

The [role](roles.md) of someone decides if they can see, change and delete segments. Without access to contacts,
someone sees the name of a segment and how many people are in it, but not who. Someone who only sees their own contacts
sees only those in the lists.

When a rule is about a sensitive field, the segment is closed for people whose role does not have **See sensitive
fields**. Otherwise, who is in it would give the value away. They do not see it in the timeline of a contact either.
