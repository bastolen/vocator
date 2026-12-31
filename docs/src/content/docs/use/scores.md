---
title: Scores
description: Give each contact points, and see how involved someone is and how that changes.
sidebar:
  order: 4
---

A score is a number for each contact, such as how involved someone is. Each score has levels, such as Low, Medium and High,
so you see at once what the number means. You can [use them](#use-a-score) in the list of contacts, segments and campaigns.

You find them in the menu under **Contacts**, at **Scores**. The score **Engagement** is there from the start. What you can
do depends on your [role](roles.md). Without **View** for scores, nobody sees anything about them.

## Make a score

1. Choose **New score**.
2. Give it a name, such as Donor.
3. Look at the **API name**. Other systems use it, and you cannot change it after saving.
4. Choose **Make score**.

Everyone starts at zero. Vocator doesn't look back at what people did before, so a new score says nothing about the past.
Each score has points of its own. **Engagement** isn't the total of the others.

Points stay until something changes them. They don't expire. A contact can also have less than zero.

## Levels

A new score has three levels: Low, Medium from 20 points and High from 50 points. On the page of the score you can change their
names and where they start, add more, and remove them. There can be ten.

The lowest level has everything below the next one, also below zero. You can change its name, but not remove it. That
way every contact always has a level.

When you save other limits, some contacts can get another level. Vocator first says how many, and which
[segments](segments.md#scores) have a rule about these levels. People can join or leave those with the next update, and that can
start [campaigns](campaigns.md). Their points stay the same, and the [timeline](contacts.md#timeline-and-notes) of each of them
says that their level changed.

You cannot remove a level while a segment or a live campaign has a rule about it.

## Use a score

| Where                                                           | What you can do                                                       |
| --------------------------------------------------------------- | --------------------------------------------------------------------- |
| [List of contacts](contacts.md#find-a-contact)                  | Show a column with the points and the level, and sort on it           |
| [Filter](contacts.md#filter) and [segments](segments.md#scores) | Find people by their points or their level                            |
| [Export](export.md#choose-the-columns)                          | Download the points and the level                                     |
| [Campaigns](campaigns.md)                                       | Split, wait and let people leave early by their points or their level |
| [API](../api/contacts.md#scores)                                | Read and change scores with another system                            |
| [Plugins](../plugins/contacts.md#change-scores)                 | Change scores                                                         |

For example, thank people as soon as they are a loyal donor:

1. Make a [segment](segments.md) with the rule **Donor (level)**, **is one of**, **High**.
2. Make a [campaign](campaigns.md#a-segment) that this segment starts.
3. Add a step **Email** with your thanks.

## The scores of a contact

The page of a contact shows a graph of how the points changed. Choose above it how far back it goes, up to two years. The
graph has room for six scores.

**Points and levels** below the graph shows each score with its points, its level and where the next level starts.

Press **Graph** or **Points and levels** to hide that part, or to show it again. A cookie remembers your choice for a year,
in this browser and for every contact.

Move over the graph to see the points of a day. With the keyboard, go to the graph and use the arrow keys. A screen reader
can also read the numbers as a table.

[Anonymous contacts](contacts.md#anonymous-contacts) have no scores.

### Change a score by hand

1. Choose **Change score** on the page of the contact.
2. Choose the score.
3. Choose **Add**, **Take away** or **Set to**, and fill in the points.
4. Write the reason. Your colleagues see it in the timeline.
5. Choose **Save**.

You need **View** for scores and **Edit** for this contact.

### Leave someone out of scores

Someone can object to being scored. In the European Union, article 21 of the GDPR gives people that right. Choose
**Leave out of scores** in the menu with the three dots on the page of the contact. Vocator then:

- deletes the points and the graph of this contact
- deletes what the timeline said about scores
- gives this contact no new points

This cannot be undone. The timeline only keeps who left this contact out, and when. The page then says
since when they are left out. **Give scores again** in the same menu ends it, and the contact starts at zero.

## Merge two contacts

When you [merge two contacts](duplicates.md#merge-two-contacts), Vocator adds up their points, also in the graph. When one of
the two is left out of scores, the merged contact is too.

## Delete a score

You cannot delete a score while a segment or a live campaign has a rule about it. Vocator shows which segments.

Choose **Delete score** in the menu with the three dots. Everyone loses their points in it, and its line in the graph. This
cannot be undone. The timelines still say what changed.

## How long the graph goes back

Vocator keeps the points of each day for two years. The command
[`cleanup:run`](../install/commands.md#clean-up) deletes older days. The points themselves stay.
