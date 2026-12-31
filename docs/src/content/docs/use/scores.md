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
| [Plugins](../plugins/contacts.md#change-scores)                 | Change scores, and add [rules](#give-points-with-rules)               |

For example, thank people as soon as they are a loyal donor:

1. Make a [segment](segments.md) with the rule **Donor (level)**, **is one of**, **High**.
2. Make a [campaign](campaigns.md#a-segment) that this segment starts.
3. Add a step **Email** with your thanks.

## Give points with rules

A rule gives points by itself when someone does something. The rules are on the page of the score, under **Rules**.

1. Choose **Add a rule**.
2. Choose what someone does, and for some rules also which email, page or event.
3. Fill in the points. With a minus in front, such as -10, the rule takes them away.
4. Choose how often it counts for the same contact: **Every time**, **Once a day** or **Only once**.
5. Choose **Use rule**, and then **Save**.

| When someone                 | When it counts                                                                                                       |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Opens an email               | The first time that someone opens each email. See [below](#rules-about-opens)                                        |
| Clicks in an email           | Any link, or only some. Clicks of programs that check links don't count                                              |
| Visits a page                | On [websites that Vocator follows](website-tracking.md), for people who agreed to that                               |
| Does an event on the website | The same, for [events that your website sends](website-tracking.md)                                                  |
| Sends any form               | Each entry that goes to the contact. For the points of one form, use [an action in that form](#points-from-one-form) |
| Unsubscribes                 | By themselves, or when a colleague or another system does it. Not after an import or a step of a campaign            |

[Plugins](../plugins/score-rules.md) can add more.

Changes to a rule count from the moment you save. Scores that people already have stay the same. When you change what a rule
is about, it is a new rule, so **Only once** can count again for everyone.

A day starts at midnight in the [time zone](../install/settings.md) of Vocator. The timeline shows the points on the line of
what happened, such as **+5 Donor** next to a click.

### Rules about opens

Vocator only knows who opened an email when that email counts opens **Per person**. A new Vocator only keeps totals. You choose
this in the settings of emails, and for one email under [**Advanced**](emails.md). When a rule can't work now, it says so.

Some inboxes open every email by themselves, also when nobody reads it. A click says more about what someone wants.

### Points from one form

Give a form its own points with the action [**Change score**](forms.md#actions). One action can change several scores, such
as +5 for Donor and +15 for Engagement. These points come on top of those from rules for **Sends any form**. The page of the form
shows both.

The step [**Change score**](campaigns.md#change-a-contact) does the same in a campaign.

On the page of a score, **Also changed by** lists the published forms and live campaigns that change it, with their points.

### Take points away from people who do nothing

Points don't expire, and a rule can't see that nothing happened. A campaign can take them away:

1. Make a [segment](segments.md) with the rule **Last activity** is more than 90 days ago. Add with **or** a group: **Last
   activity** is not filled in, and **Added** is more than 90 days ago. That one is for people who never did anything.
2. Make a campaign that starts when someone [comes into that segment](campaigns.md#a-segment).
3. Switch on **Contacts can start this campaign again** and **End the run when someone leaves the segment**.
4. Add the step **Change score** and take away 5 points.
5. Add the step **Wait** of 30 days.
6. Add the step **Start campaign** and choose **This campaign**.

Everyone in the segment then loses 5 points every 30 days. As soon as someone does something, they leave the segment with the
next update, and the campaign ends for them.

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

You cannot delete a score while a segment or a live campaign has a rule about it.

Choose **Delete score** in the menu with the three dots. Vocator shows which segments, campaigns and forms use it. Everyone
loses their points in it, and its line in the graph. Its rules are deleted too. A form that changes the score goes on without
it, and people in a campaign wait at that step until you change it. This cannot be undone. The timelines still say what changed.

## How long the graph goes back

Vocator keeps the points of each day for two years. The command
[`cleanup:run`](../install/commands.md#clean-up) deletes older days. The points themselves stay.
