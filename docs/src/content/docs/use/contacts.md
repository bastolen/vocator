---
title: Contacts
description: Keep the people you know in one place, with their details, notes and timeline.
sidebar:
  order: 3
---

A contact is a person that you know. Choose **Contacts** in the menu to see them all. What you can do
there depends on your [role](roles.md).

## Add a contact

Choose **New contact**. A contact needs an email address or an external ID. The rest you can leave empty.

The form has an address of its own, `/auth/contacts/new`, so you can bookmark it or send it to a colleague. When you
close it, you are back in the list as it was. Vocator asks first when you typed something.

| Field                            | What it is for                                                                |
| -------------------------------- | ----------------------------------------------------------------------------- |
| **First name** and **Last name** | How the person is called                                                      |
| **Email**                        | Vocator saves it in small letters                                             |
| **Phone**                        | You can write it as you like. Searching also works without the spaces         |
| **External ID**                  | The number or code of the person in another system, such as a customer number |

Below these are the [contact fields](contact-fields.md) that your team added.

To add many people at the same time, [import a file](import.md).

Under the name on the page of a contact is the **Vocator ID**, with a button to copy it. Vocator makes it, and it never
changes. With it you can [update contacts with an import](import.md#update-contacts-by-their-vocator-id).

### Two people with one email address

Two contacts can only have the same email address when each of them has its own external ID, such as a parent
and a child with one address between them. No two contacts can have the same external ID, except after an
[import by Vocator ID](import.md#update-contacts-by-their-vocator-id).

### Someone who may be there already

When you save a contact that looks like another one, Vocator first shows who that is. Choose a name to open that
contact in a new tab, or **Save anyway** when it is someone else, or when you are not sure. Both are then in the
list of [possible duplicates](duplicates.md).

## Find a contact

Type a part of a name, email address, phone number or external ID in the search field. It also looks in
[contact fields](contact-fields.md) that are searchable. Capitals and accents make no difference, so jose also finds
José. With more words, a contact needs all of them, in any order.

- The contact who did something last is first. Contacts without any activity come after them, with the
  newest first. Choose **Name**, **Last activity** or **Added** above the list to
  change the order.
- Each [score](scores.md) can be a column too, with the points and the level. Choose its title above the list to put
  the most points first, and again for the fewest. People without scores come last. On a phone, a list in
  that order shows the points where the last activity usually is.
- **Columns** decides what you see of each contact. Vocator remembers it for you, and nobody else sees the
  change.

### Filter

**Filter** above the list opens the same [rules](segments.md#rules) as those of a segment. Choose
**Show contacts** when they are ready. The search field then only looks in the contacts that match.

A filter looks at how contacts are now. Only a rule about a segment uses the people who were in it after its
last update.

**Save as segment** makes a [segment](segments.md) with these rules. It is there when your role lets you
change segments. What you typed in the search field does not go along.

You cannot filter on a sensitive field without **See sensitive fields**, or on segments or scores when your role does
not show them.

### Last activity

**Last activity** is when a contact last did something themselves. When you or a colleague changes a contact, that
does not count. Until there is something, it says **No activity yet**.

A click on a link in an [email](emails.md#clicks) counts, and [plugins](../plugins/contacts.md) can report other things.
The page of a contact has the whole date and time.

### Share a list

The address in your browser has what you searched for, the filter, the order, the page and whether you see anonymous
visitors. Copy it to send the list to a colleague. They see the same list, but only the contacts that their
role lets them see.

Columns are in the address after you change them in the list, until they are the usual ones again. Without
columns in the address, your colleague sees the ones they chose themselves. Opening a link never changes those.

What you searched for and the filter are part of that address, and stay in the history of your browser. Your browser does not
send them to the server as an address, so they are not in a log there. Still, think about who you send them to
when there is a name or an email address in them.

### Anonymous contacts

An anonymous contact has no email address and no external ID. It comes from a [form](form-entries.md#anonymous-contacts)
that did not ask for one, or from [website tracking](website-tracking.md#follow-visitors). It can have details, such as a
name and a phone number.

You do not see them until you turn on **Show anonymous contacts**. That choice is only there when there are any. They get
no emails, are never in a segment or campaign, and do not count on the dashboard.

An anonymous contact becomes a normal one when:

- you fill in an email address or external ID with **Edit**;
- you choose **Merge with a contact** in the menu with the three dots. What it had goes to that contact. See
  [merge two contacts](duplicates.md#merge-two-contacts);
- someone sends a form with an email address or external ID, and the
  [Vocator ID](form-entries.md#which-contact-gets-the-answers) or website tracking says that it is the same person.

You cannot add one by hand.

The number next to the title counts the people in the list, so it follows this choice and what you search for.

## Change a contact

Choose a contact to open its page. The details are in tabs when your team made
[groups of contact fields](contact-fields.md#groups). **Edit** changes the details. Tags and the owner are saved as soon as you
change them.

- **Tags** are short words to group people, such as Student. While you type, you see the tags that you
  use already. Press Enter to add one.
- **Owner** is the colleague who looks after the contact. A role can be limited to someone's own contacts, and
  then the owner decides who sees it.
- **Segments** shows the [segments](segments.md) that someone is in. You can add or remove them here too.

## Scores

The page of a contact shows their [scores](scores.md#the-scores-of-a-contact), with a graph of how they changed, if your role
lets you see scores.

## What is planned

Below the details you see what is going to happen with this person in [campaigns](campaigns.md) and
[broadcasts](emails.md#send-it-to-segments), with the soonest first. Select an item to open the campaign at that step, or the broadcast. The menu of
the item has the same. With nothing planned, **Planned** is not there.

- Of each campaign that they are in, you see the next step, with what kind of step it is and when Vocator expects it. What comes
  after that is not in the list, because a split or an answer can still change it.
- During a wait, you see the step after the wait.
- When someone is in the same campaign twice, it is in the list twice.
- A broadcast is there when this person is in one of its segments now, and can get the email. Who gets it is only decided when it
  starts, so until then it says **Gets this if nothing changes**.
- [Plugins](../plugins/add.md) can add lines of their own.

Sometimes it is not just a time:

| What you see        | What it means                                                                                                                                                                         |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Now**             | It is the turn of this step                                                                                                                                                           |
| **at the latest**   | The campaign [waits until](campaigns.md#wait-until) something happens, and goes on then or at this time                                                                               |
| **Waits until**     | This person got enough marketing emails, and can get this one then                                                                                                                    |
| **Tries again**     | The step did not work, and Vocator tries it again then                                                                                                                                |
| **Paused**          | The campaign or the broadcast is paused. Nothing happens until someone continues it                                                                                                   |
| **Needs attention** | The step does not work since that day, and Vocator does not try it again. Open the campaign to solve it. With **Campaign paused** below it, someone also has to continue the campaign |

You see campaigns when your role lets you see campaigns, and broadcasts when it lets you see emails. When a step, a time or a
broadcast would say something about a sensitive field, you only see that with **See sensitive fields**.

### Take someone out of a campaign

Choose **Take out of campaign** in the menu of the item. After you confirm, nothing more happens for this person in that campaign,
also when they are in it more than once. You cannot undo it. An email that is already on its way still goes out.

The timeline says who did it. Whether this person can start the campaign again depends on
[**Contacts can start this campaign again**](campaigns.md#more-than-once).

You need [**Run**](roles.md#parts-of-vocator) for campaigns. You cannot take someone out of a broadcast.

## Send an email

**Send email** sends a published email to this contact. See
[Send it to a contact](emails.md#send-it-to-a-contact).

## Unsubscribed

Under **Emails** on the page of a contact, you see which emails someone gets. People
[unsubscribe](emails.md#the-link-to-unsubscribe) themselves with the link in an email. When they ask you, choose
**Unsubscribe**. They then only get [service emails](emails.md#marketing-or-service). You see since when, why, and
which email they used.

Someone is subscribed again when:

- they choose that on the page where they unsubscribed
- they tick a [consent](forms.md#consent) question in a form
- you choose **Subscribe again**. Only do that when they asked for it. You have to give a reason

### Addresses that do not work

When an address does not exist, Vocator unsubscribes the contact by itself. The same happens after five temporary
problems in a row, such as a full mailbox, over at least two weeks. Service emails stop too, because they cannot arrive.
At the top of the page you see why, since when, and with which email.

Fill in another address, and this person gets emails again. Someone who unsubscribed themselves stays unsubscribed.
When the address works again, choose **Subscribe again**.

Someone who marks an email as spam is unsubscribed too. They still get service emails.

Vocator hears most of this from your [mail service](email.md#bounces-and-spam-reports). In a
[segment](segments.md), the rule **Unsubscribed by Vocator** finds these people.

### Do not contact

**Do not contact** stops every email to someone, also service emails. You have to give a reason, and it
stays until someone chooses **Allow contact again**. The [activity log](activity.md) says who did it, but not for whom.

The [timeline](#timeline-and-notes) has all of this, with who did it and why.

## Change many contacts at once

Select contacts with the box in front of their name. On a phone, choose **Select** first. The selection stays when you
go to another page. When you select everyone on a page, you can choose to select everyone in the list, so also who is
on the other pages. With a [filter](#filter) or a search, that is everyone who matches.

At the bottom you then see what you can do, depending on your role:

- **Tags** adds and removes tags.
- **Owner** gives the contacts another owner, or none.
- **Export** [downloads them as a file](export.md).
- **Delete** deletes the contacts for good. Vocator asks for your password when you did not give it in the last 15
  minutes. With more than 50 contacts, you also type how many there are.
- [Plugins](../plugins/contacts.md#add-an-action-for-many-contacts) can add more.

You first see for how many contacts it is. That can be fewer than you selected, when your role only lets you change
your own contacts.

A change of at most 500 contacts is ready right away. For a larger one, the command
[`bulk-change:run`](../install/commands.md#change-many-contacts) has to run on the server. Until then the page says
**Waiting**, above the list. After that you see how far it is, also when you close the page and come back. You can stop it
in the same place. What was changed by then stays that way. It is for the contacts that
were in the list when you started, so not for someone who is added later.

The timeline of each contact says what changed, who did it, and that it was a change of many contacts. When nothing
changed for a contact, such as when it had the tag already, nothing is added. The
[activity log](activity.md) says how many contacts someone deleted.

## Timeline and notes

The page of a contact has a timeline, with the newest first. It shows:

- who added the contact
- who changed it and when, with what it was and what it became
- which [import](import.md) added or changed the contact
- which [app](apps.md) did, when another system uses the API
- why details from another system changed this contact, such as the
  [duplicate rule](duplicates.md) that matched
- which contact was merged into this one, by whom, and what changed or did not stay
- who said that a possible duplicate is another person
- the notes of you and your colleagues
- which [segments](segments.md) the contact joined and left and what caused it, if your role lets you see segments
- changes to their [scores](scores.md) by hand with the reason, and each new level, if your role lets you see scores. Points for
  something else are on the line of what happened, such as **+5 Donor** next to a click
- who [exported](export.md) the contact
- which [forms](form-entries.md) someone sent, with their answers and what changed
- which [campaigns](campaigns.md#in-the-timeline) this person started, with the steps that they had, if your role lets you
  see campaigns, and who took them out of one
- which [emails](emails.md#send-it-to-a-contact) were sent, and why one was not. **View email** shows what the contact
  got, if your role lets you see emails
- which links in those emails someone [clicked](emails.md#clicks), and when they opened an email that counts
  [opens](emails.md#opens) per person
- which websites they [visited](website-tracking.md#in-the-timeline) after they agreed to it, and when they agreed or
  withdrew that
- which emails did not arrive and why, and which they marked as spam. **Show the answer** has the words of the other
  server
- when someone [unsubscribed](#unsubscribed), subscribed again or was put on do not contact, and why
- what [plugins](../plugins/contacts.md#add-to-the-timeline) add

Each item says what happened, who did it or what caused it, and when. A person has a round picture with their
letters. An import, an app, a segment rule or a plugin has an icon. An old item can say **Not recorded** when Vocator did
not keep who did it.

When details change, you see which ones. Choose **Show changes** to see what they became and what they were. A long note
shows its first lines, and **Show the whole text** opens the rest. **Open all** does this for the whole timeline.
Segments that a contact joined or left at about the same moment are together in one item.

With the button above it you choose what you see, such as only the notes or only what people did. It says how many
there are of each. For segments, it counts every segment that the contact joined or left.

The timeline of a contact from before Vocator had one starts with who added it. Earlier changes are not in it.
When someone replaces an option of a [contact field](contact-fields.md), or deletes the account of an owner, all
contacts with that option or owner change at once. Their timelines say so, with the reason.

Of a sensitive field, the timeline only says that it changed. That counts for everyone, also with the permission
to see sensitive fields. Only when a [link](emails.md#a-website-for-each-contact) goes to the address in such a field, people
with that permission see it at a click. When you make a field sensitive, or erase the values of a deleted field, Vocator erases
the earlier values in every timeline too.

### Write a note

Choose **Write a note**. Everyone who can see the contact can read it, so do not put anything in it that belongs in
a sensitive field.

You can write a note when your [role](roles.md) lets you edit the contact. Only you can edit your notes. You and
administrators can delete them, and then they are gone for good. An app can only change and delete its own notes.

## Delete website visits

Choose **Delete website visits** in the menu with the three dots, for example when someone asks for it. The pages that they
opened and the devices go for good, and the contact stays. The timeline says who did it. It still says when this person
agreed to being followed. You need the permission to delete the contact.

Vocator stores new visits as long as this person agrees. They stop that on [your website](website-tracking.md#pass-on-permission).

## Delete a contact

Choose **Delete contact** in the menu with the three dots. Vocator deletes everything about the person, also the
timeline and the notes, and you cannot undo it. The [activity log](activity.md) only says that you deleted a contact, not who it was.
A [backup](../install/backup.md) that you made before still has the person in it.

Vocator then also forgets that someone unsubscribed or was on do not contact. When you add or import them again later, they can
get emails again. The window to delete them says so.
