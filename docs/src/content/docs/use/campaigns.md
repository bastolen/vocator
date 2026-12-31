---
title: Campaigns
description: Send the right emails after someone sends a form or joins a segment, with waits and different paths.
sidebar:
  order: 5
---

A campaign is a row of steps, with a path for each kind of person when you want. It starts with something a
contact does, such as sending a form or joining a segment. You find campaigns in the
menu, when your [role](roles.md) may see them. Campaigns that belong together can go in a [category](categories.md).

:::caution
For the steps of a campaign, the command [`campaign:run`](../install/commands.md#do-the-steps-of-campaigns) has to run on
the server. Without it, people start a campaign and nothing more happens.
:::

## Make a campaign

Choose **New campaign**, write a name and choose [what starts it](#what-starts-it): a [form](forms.md) or a
[segment](segments.md). You can choose another form or segment later, but a form does not become a segment, because the
steps can use what comes with the start. Duplicate the campaign for that. Only people who work in Vocator see the name.

Everything you change is saved in the draft, and nobody gets it before you [put it live](#put-it-live). When someone else changed the same campaign, you choose which one to keep.

## Add steps

At the bottom left of the canvas are the steps that you can add. Drag one to its place, and a line shows where it lands.
You can also:

- choose the plus at the end, or the one that shows when you point at a line
- click a step at the bottom left, which adds it after the selected step or at the end

You never have to line up anything, because Vocator places the steps itself.

| Step                    | What it does                                                                                |
| ----------------------- | ------------------------------------------------------------------------------------------- |
| **Email**               | Sends an [email](emails.md) that is published                                               |
| **Wait**                | Waits for a while, until a date, or until a number of days before or after a date           |
| **Wait until**          | Waits until someone does something, such as clicking in an email, for as long as you choose |
| **Split on data**       | Chooses a path by the answers of the form or by what Vocator knows about the contact        |
| **Split on an email**   | Chooses a path by what someone did with an email of this campaign                           |
| **Split at random**     | Divides people over paths by percentages                                                    |
| **Tell a colleague**    | Sends an email about the contact to a colleague, the owner or another address               |
| **Tell a system**       | Sends data to a web address, such as that of a web shop                                     |
| **Change fields**       | Fills in, changes or empties [contact fields](contact-fields.md)                            |
| **Change tags**         | Adds and removes tags                                                                       |
| **Change owner**        | Gives the contact another owner, or none                                                    |
| **Change segments**     | Adds the contact to a [segment](segments.md), or removes them from it                       |
| **Change score**        | Adds points to one or more [scores](scores.md), or takes them away                          |
| **Change subscription** | Unsubscribes the contact from marketing emails, or subscribes them again                    |
| **Add a note**          | Writes a note in the timeline                                                               |
| **Start campaign**      | Starts another campaign for this person, or this one again                                  |
| **Delete contact**      | Deletes the contact for good                                                                |
| **Leave campaign**      | Ends this campaign or another one for this person                                           |

[Plugins](../plugins/campaign-steps.md) can add more.

Click a step to change it. Without a name of its own, a step is called after what it does. To move a step, drag it to
another place. In the menu next to **Done** you can move, duplicate or copy it. A copied step can be pasted in another
campaign too, with the menu of a plus.

**Undo** and **Redo** at the top work for every change.

### Email

Choose an email, or make one with **New email**. When you open the email from the campaign, the list of
[merge tags](emails.md#merge-tags) also has what comes with the start, such as `{{entry:course}}` for an answer of the form
or `{{segment:name}}`.

Someone who reached the [frequency limit](email.md#frequency-limit) waits at a marketing email until they can get one again, and
then goes on. The days and hours of the step count then too. The [results](#see-the-results) of the step say how many people
wait for this. Service emails never wait.

### Wait

- **For a while**: minutes, hours, days, weeks or months. From a day on, you can choose the time of the day.
- **Until a date**: a date and a time.
- **Until a date of the form or contact**: a number of days before or after a date in the form or in a
  [contact field](contact-fields.md). With 0 days, it is the day itself. Switch on **Every year** for a birthday.

### Wait until

Someone goes on as soon as something happens. Choose what:

- **Someone does something with an email**: clicks any link or a certain one, opens the email, or the email does not arrive. It is
  an email that this campaign sent before this step. Whoever did not get that email does not wait.
- **Someone sends a form**: an entry counts from the start of the campaign, also when it came in during an earlier step. The
  entry that started the campaign does not count.
- **Someone is in a segment**, or **The contact fits rules**: whoever already is or does goes on right away. A segment follows
  [`segment:update`](../install/commands.md#update-segments), so that can take a little longer.
- **Someone visits a page** on one of your websites or a landing page. You choose the address in the same way as in a
  [segment](segments.md#website-visits). A visit counts from the start of the campaign, and only of someone whom
  [website tracking](website-tracking.md#follow-visitors) follows.
- **Someone does something on a website**: any of the [events](website-tracking.md#events), such as a download, or one that
  your website sends itself. It counts in the same way as a visit to a page.
- Something in a [plugin](../plugins/campaign-starts.md), such as an order. It also counts from the start of the campaign.

For a form and for a plugin, **Add what is the same** compares what comes in with what this person started with or with a contact
field. Someone who asked for a brochure about pottery then only goes on when they sign up for pottery, and not for drawing.

**At most** is how long someone waits. Whoever does it takes the path **In time**, and the others take **Not in time** when the time
is over. Vocator looks every time that [`campaign:run`](../install/commands.md#do-the-steps-of-campaigns) runs, so someone goes on
within a minute or so. During a [pause](#pause), nobody goes on. What happens meanwhile still counts.

### Split on data

Each path has rules that say who takes it, such as a course start date in the next 30 days. They work like the rules of a
[segment](segments.md), and can be about the answers of the form, a contact field, a tag, the owner, a segment, a [score](segments.md#scores) or its level, the
[emails](segments.md#emails) that someone received, opened or clicked in, or their [website visits](segments.md#website-visits). Choose **Choose who** to write them.

Two kinds of rules are only in campaigns:

- **Now in campaign** and **Went through campaign** look at other campaigns. Someone went through a campaign after the last
  step of a path, and not after **Leave campaign** or when someone stopped it. When you choose the campaign itself, the run
  that is at the split does not count.
- **Is the same as** compares an answer with a contact field of the same type, such as the city in the form with the city of
  the contact. Capitals make no difference. When one of them is empty, they are not the same.

Someone takes the first path that fits, from the top. Whoever fits none of them, or has nothing filled in, takes the last
one. With one path and the last one, they are called **Yes** and **No** until you give them a name. You can add up to ten.

Vocator looks at the contact at the moment that this person comes at the split, not when the campaign started. When the
split has a time under **When**, it looks at that later moment. The answers of the form do not change.

Everyone who may edit campaigns can use a sensitive field in a rule. They do not see what is in it.

### Split on an email

Choose an email that this campaign sends before the split, and for each path what someone did with it:

- **Clicked any link** or **Clicked a certain link**. A click by a program that checks links does not count.
  A link that someone [fixed](emails.md#fix-a-link) counts with its old and its new address.
- **Opened the email**. Some email programs hide this, and others open every email by themselves, so a click is more certain. It only
  works for emails where Vocator counts [opens](emails.md#opens) per person.
- **The email did not arrive**: the mail service refused the address, or the email [came back](email.md#bounces-and-spam-reports) later. That can take
  a while, so put a **Wait** before the split.

Someone takes the first path that fits, from the top. Whoever did none of it, or did not get the email, takes the last one. Vocator
looks at the moment that this person comes at the split. Put a **Wait** before it, or use [**Wait until**](#wait-until) to go on as
soon as someone clicks.

### Split at random

Give each path a percentage. Together they have to be 100%. **Divide evenly** makes them all the same again.

### Change a contact

- **Change fields** changes one or more fields. You can fill in a value, make the field empty, or copy a value from the start
  or from another field. A number can go up or down, and a date can become the day that someone gets here, with some days more or
  less. A value in a text field can have [merge tags](emails.md#merge-tags), such as `{{contact:first_name}} from
{{entry:city}}`. When there is nothing to copy or to fill in, the field stays as it is. The email address and the external ID say who someone is, so a
  step cannot change those.
- **Change owner** gives every contact the same owner, or divides them over a few colleagues in turn. Whoever cannot sign in
  any more, or may not see contacts, misses a turn.
- **Change segments** does the same as adding or removing someone by hand. What a colleague or an app chose for this person
  stays.
- **Change score** can change several scores at once. The points show in the timeline of the contact, on the line of the
  campaign. See also [how to take points away from people who do nothing](scores.md#take-points-away-from-people-who-do-nothing).
- **Change subscription** needs a reason to subscribe someone again. The reason is in the timeline.
- **Add a note** can have [merge tags](emails.md#merge-tags), such as a remark from the form.

A value of a sensitive field can only go to another sensitive field. In a note or an email to a colleague, it is left out.

When a value does not fit in its field, the contact stays at the step and [you can see why](#when-something-goes-wrong).

### Tell a colleague

The email has your message, the name of the contact and a link to the contact. It goes to a colleague, to the owner of the
contact or to another address. An email to another address has no link. Without an owner, nobody gets an email and the contact
goes on.

### Tell a system

This step sends a request to another system, such as a web shop or an accounting program. The documentation of that system
says what it wants to get. Fill in:

- the **method**, usually `POST`
- the **address**, which starts with `https://`. Its host has to be in the list of [allowed hosts](#allowed-hosts)
- the **content**, as JSON or something else. A `GET` has none
- **headers**, such as `Authorization` for a key

You can use [merge tags](emails.md#merge-tags) in all of them, except in the name of the system. For example:

```json
{
  "email": "{{contact:email}}",
  "course": "{{entry:course}}",
  "total": {{event:order.total}}
}
```

Vocator writes every value in the right way for JSON. Between quotes it becomes text. Without quotes, a number stays a number,
and `null` means that there is nothing. A date is written as `2027-03-04`.

Switch on **Keep it secret** for a key or a password. Vocator stores it encrypted, and nobody can read it again. It only goes
to the address that was there when you saved it. When you change the address, fill it in again.

What happens next depends on the answer:

| Answer                                                            | What Vocator does                                                                |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| A status from 200 to 299                                          | The contact goes on. Vocator does nothing with the content of the answer         |
| 408, 425, 429, or 500 and higher, or no answer within ten seconds | Tries again for up to a day                                                      |
| Anything else, also a redirect                                    | The contact stays at the step, and [you can see why](#when-something-goes-wrong) |

In rare cases the same request arrives twice, such as when the server stops halfway. Both then have the same
`Idempotency-Key` header, so the other system can leave out the second one.

The data leaves Vocator, also the values of sensitive fields when the step uses them. Whoever may put campaigns live can do
that, and an administrator decides to which hosts. In a test, sensitive values stay hidden for people who may not see them.

#### Allowed hosts

Vocator only sends data to hosts that an administrator allows, so nobody can send it somewhere else by mistake or on purpose.
Without a list, it sends nothing. An administrator adds the hosts under **Settings**, **Server**, on the tab **Network**, or in
[`.env`](../install/settings.md) as `ALLOWED_HOSTS`. The list is for every campaign and every plugin.

| Type                | What it allows                                                            |
| ------------------- | ------------------------------------------------------------------------- |
| `shop.example.com`  | Only this domain                                                          |
| `*.example.com`     | Every subdomain, such as `shop.example.com`, but not `example.com` itself |
| `10.0.0.5`          | An IP address                                                             |
| `10.0.0.0/24`       | Every IP address in a subnet                                              |
| `erp.internal:8080` | Only this port. Without a port, every port is allowed                     |

In [test mode](email.md#test-mode), nothing goes to these hosts either, unless an administrator allows that.

When you remove a host, contacts stay at the steps that send something to it, and
[you can see why](#when-something-goes-wrong).

Addresses start with `https://`. Only an IP address in your own network, and a name that only works there, such as `erp` or
`erp.internal`, can use `http://`.

A domain such as `erp.example.com` can also point to a system in your own network. Then add its IP address or subnet too. This
stops the owner of another domain from letting it point to a program on your server.

### Start campaign

The rules of the other campaign say whether this person may start, such as **Contacts can start this campaign again**. When
they may not, or when that campaign is not live, nothing happens and the timeline says why. When both campaigns have the same
start, the answers of the form go along.

With **This campaign**, the contact starts again with the same answers. When people cannot be in it several times at once, the
run that they are in ends first.

Campaigns can start each other. Vocator stops after ten times in a row within a day, so nobody gets emails without end. For the
same reason, joining a segment starts a campaign at most ten times a day for the same person.

### Delete contact

This step deletes the contact for good, just like [**Delete contact**](contacts.md#delete-a-contact) in the menu of a contact. Everything about
the person goes: the timeline, the notes, the entries of forms and all their runs in every campaign. You cannot undo it, so the
step has a warning, and Vocator warns again when you put the campaign live. You need only the permission **Run** for campaigns, also
when your role cannot delete contacts.

It is always the last step of a path. To give people some time first, choose when the step happens, such as after 30 days.

The [results](#see-the-results) still count these people at every step that they did, but not what they did with the emails. The
[activity log](activity.md) says which campaign deleted a contact, but not who it was.

### Leave campaign

With **This campaign**, this person leaves, and nothing more happens. Nobody gets a step that comes after it on the same path,
so that step gets a mark. Other runs of this person go on.

With **Another campaign**, every run of this person in that campaign ends, and this one goes on.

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

All times are in the [time zone](segments.md#time-zone) of Vocator. With **Use the time zone of the contact**, 09:00 is
09:00 where this person lives. Vocator reads it from the [contact field](contact-fields.md) **Time zone**, such as
`Europe/Amsterdam`. When that is empty or not a time zone, it uses its own.

## What starts it

The start is the first on the canvas. Select it to change it, and to see what the steps can use.

### A form

Everyone who sends the form starts. When you choose another form that does not have an answer that a step waits for, that
step gets a mark.

The answers stay as they were when this person sent the form, also when the contact changes after that. An entry that
looks like [spam](form-entries.md#spam) starts nothing, unless it has a route of its own.

### Suspected spam

Switch on **Route for suspected spam** under **Advanced**, next to the start. A second path then begins at the start. Use it,
for example, to ask a colleague to look at an entry that may be real.

Suspected spam has no contact, so this route only has steps that work without one:

- **Wait**. It can also wait for a date in the form.
- **Split on data**, with rules about the answers of the form.
- **Tell a colleague**. The email has a link to the entry for a colleague who may see entries. It cannot go to the owner of the contact.
- **Tell a system**, with the answers of the form.

The route never joins the normal one. Who leaves early and how often someone can start do not count for it, and a test does not
go through it. The numbers of the campaign show suspected spam apart.

When someone says that the entry is [not spam](form-entries.md#spam), they choose whether it starts the normal route, and
whether the route for suspected spam ends. Vocator deletes suspected spam after 30 days, and then its run ends too.

### A segment

Everyone who joins the segment starts, because of its rules or because someone adds them. The steps can use the name of the
segment and the moment of joining, as they were then. Next to the canvas you also choose:

- **Whoever is in the segment already starts too**: this happens when the campaign goes live. Before that, Vocator says how
  many people it is for. It is on, unless you switch it off.
- **End the run when someone leaves the segment**: without it, they still get the rest of the steps.

For a segment, **Contacts can start this campaign again** is off at first, so someone who leaves the segment and joins it
again does not start again.

### Add people by hand

Choose **Add to campaign** in the menu of a [contact](contacts.md), or select contacts in the list and choose it under
**More**. They start right away at the first step of a campaign that is live, whatever starts it. You need the permission
[**Run**](roles.md#parts-of-vocator) for campaigns.

Nothing comes with such a start. An email shows the default text of a merge tag, and at a split on an answer, they take the
last path. Someone who went through the campaign before, or who is still in it, does not start when the campaign does not
allow that. Vocator says so.

To take someone out again, use the menu in [what is planned](contacts.md#take-someone-out-of-a-campaign) on the page of the
contact.

### Another system

A shop or a booking system can start the campaign for a contact, [through the API](../api/campaigns.md). Next to the canvas you
get the address, and an example to copy for whoever builds it.

The steps can use everything that the other system sends, such as the number of an order. Vocator learns which values there are from
the requests, so they are in the list after the first one. The campaign does not have to be live for that. Before the first request
you can also:

- **Paste an example** in JSON. Vocator only reads which values are in it.
- **Add a name** by hand, such as `order.number`.

Next to each value you see an example from the last request, and its type. Choose another type when Vocator has it wrong, for example
when an order number is a text. You need to be allowed to see the contact of that request to see the examples.

When a value is missing or of another type, an email shows the default text, someone takes the last path of a split, and a wait
for that value holds nobody.

### Something in a plugin

[Plugins](../plugins/campaign-starts.md) can add other ways to start, such as an order in a webshop.

### More than once

Each start is a run of its own, with what came with it. Next to the canvas you choose:

- **Contacts can start this campaign again**: without it, each contact goes through the campaign once, also when you put a
  new version live.
- **Contacts can be in it several times at once**: without it, a new start does nothing while this person is still in the
  campaign.
- **Leave at the end of a path**: without it, people stay in the campaign after their last step, and count as in progress.

## Who leaves early

Some people no longer belong in a campaign, such as someone who became a customer. Click the start of the campaign, and choose
**Choose who** under **Who leaves early**. You make the rules in the same way as those of a [segment](segments.md). They can
also be about who is in another campaign, or went through it. They look at the contact as it is now, and not at the answers of the form.

Whoever fits the rules leaves the campaign, wherever they are in it: in the middle of a wait, at a step that does not work, or
at the end when people stay there. That also happens while the campaign is paused. Vocator looks every time that
[`campaign:run`](../install/commands.md#do-the-steps-of-campaigns) runs, and again right before each step. An email that is
already on its way still goes out. Someone who fits the rules at the start leaves before the first step.

The rules belong to the version. Whoever is in an older version keeps the rules of that one. A rule about a segment follows
[`segment:update`](../install/commands.md#update-segments), so that can take a little longer.

When a rule comes from a plugin that is off, nobody leaves early by the rules of that campaign. Its steps wait until the
plugin is back, so nobody gets an email that they should not get.

## Check

Choose **Check** to see what is missing, such as an email that is not published yet. Each line brings you to its step.

## Test with one person

Choose **Test** to go through the draft with one contact, before you put it live. On a phone, it is in the menu. You choose
the contact and press a button for each step. You never wait: Vocator shows when the step would happen, and goes on.

- **Emails** are not sent. Choose **Show the email** to see what this contact would get. With **Send the emails to me**, you
  get them at your own address. You can send 20 tests in an hour.
- **Split on data** takes the path that fits this contact. For **Split at random**, you choose the path.
- For **Split on an email** and **Wait until**, you say what this contact does.
- **Who leaves early** counts too, with the date in the test.
- **Tell a system** sends nothing. You see what the system would get, without the headers.
- Steps that change something, tell a colleague, or start or leave another campaign do nothing. So a split after them sees the
  contact as it is now.

A campaign that starts with a form uses the last answers of this contact. Someone who never sent the form has no answers.
When the campaign starts with a segment, the contact doesn't have to be in it.

The contact doesn't change, nothing goes in the timeline, and other systems get nothing. A test isn't in the numbers of the
campaign either. When you may not see sensitive fields, Vocator doesn't show what depends on them, and you choose the path
yourself.

To test, your role needs **Edit** for campaigns and **View** for contacts. To see the emails, it needs **View** for emails, and
to get them at your own address, **Edit** for emails.

## Put it live

Choose **Put live**. When something is missing, Vocator shows what. Otherwise the draft becomes a version with a number, and
everyone who starts from then on gets that version. Whoever sent the form before does not start. With a segment, you see how
many people start right away. You need the
permission [**Run**](roles.md#parts-of-vocator) for campaigns, also when there is an email in it.

You can only put a step live that does what you may do yourself. To change contacts, you need **Edit** for all contacts. For
**Change segments**, you need **Edit** for segments, and for an email to another address **Send to one person** for emails. Steps that were live
already do not count.

You can go on with the draft after that. Nobody notices until you put it live again. At the top you choose between the
version that is live, on a dark background, and **Draft**. You cannot change a version.

When there are still people in an older version, you choose what happens to them:

- **Let them finish**: they go on with the steps that they started with.
- **End them now**: they leave the campaign, and get nothing more from it.

An email that you publish again is different: from then on, everyone gets its new version, also people who are already in
the campaign.

**Versions** in the menu of a campaign shows every version, when it was live, who did that and how many people went through
it. Open one to see its steps and [results](#see-the-results), or choose a number to see who they are.

While a campaign is live, you cannot delete it, or an email, form, segment, contact field or other campaign that it uses.

### Go live later, and end

Under **When** you choose between now and a date and time. The version that is planned does not change any more, and you
cannot delete what it uses. At the top of the campaign you see when it goes live, and **Cancel plan** takes that back. There
is one plan at a time: another one takes its place.

With an **End date**, nobody new starts after that moment. Whoever is in the campaign then finishes it. The end belongs to
the version, so for the next version you choose it again.

Dates and times are in the [time zone](segments.md#time-zone) of Vocator. The version goes live the first time that
[`campaign:run`](../install/commands.md#do-the-steps-of-campaigns) runs after it.

### Pause

**Pause** holds everything: nobody goes on to a next step, and nobody new starts. An email that is already on its way still
goes out. Vocator keeps who would start meanwhile. You can still change the draft, and put a new version live. The
campaign stays paused until someone continues it.

**Continue** asks two things:

- **Waits that ended during the pause.** With **Keep the times as they are**, whoever waited long enough goes on right
  away. With **Wait longer**, every wait lasts longer by the time of the pause, also one until a date.
- **New starts that were kept.** They start now, and their waits count from now. Or you leave them out, and they
  never start this campaign.

### Stop

**Stop** makes sure that nobody starts any more. You choose whether the people in it finish or leave right away. You can put
the campaign live again later. **Stop** also cancels a plan.

### See the results

Open the version that is live. Its canvas shows what happens:

- A line is wider when more people came along it, and each path says how many runs took it.
- A wait says how many people are there now. An email says how many people opened it. When Vocator does not follow opens for
  each person, that is how many clicked or how many emails were sent.

Below the canvas are the number of runs and people, and how many are in progress. Choose a period to count only the runs
that started in the last 7 or 30 days. For another version, open it from **Versions**. Suspected spam is counted apart.

- **Choose a step** for its numbers, and for who is there now, since when and until when.
- **People** shows everyone in this version, or only who is still in it.
- **Who left, and where** says why runs ended and what their last step was.
- **Find a person** at the top shows which way each run of one contact took, in every version, with the time and the
  reason of each choice.

To see names you need **View** for contacts, and you only see the contacts that you may see. When a step gives the value of
a sensitive field away, people who may not see that field do not see who is there. When a contact is deleted, their runs
stay in the total for **All time**, but not at the steps. Only when a step of this campaign [deleted them](#delete-contact), the steps
still count them.

### When something goes wrong

A step that fails, for example because a mail service does not answer, is tried again after 1, 5, 15 and 30 minutes, and
then less and less often, for a day. After that, this person stays where they are, and the campaign says how many times
that happened. Someone without an email address, or who unsubscribed, goes on with the next step.

**See what does not work** shows every step where people stay, who they are, and why. For one person or for everyone at that
step, you choose:

- **Try again**, for example after you changed the key of the mail service
- **Skip step**: they go on with the next one. At a split, they take the last path
- **End run**: they leave the campaign. This cannot be undone

You need **Run** for that. Someone whom you may not see has no name in the list, but the buttons for everyone count for them
too.

When a step does not work for 20 people or more within an hour, and for more people than it works for, Vocator **pauses the
campaign by itself**. Whoever put it live gets an email. When that person has no access any more, the administrators get it. The
campaign is also on the [dashboard](dashboard.md). Solve what is wrong, choose **Try all again**, and continue the
campaign.

## In the timeline

The [timeline](contacts.md#timeline-and-notes) of a contact says which campaign this person started, and why. **Show steps**
shows what they got, which path they took and why. When a path depends on a sensitive field, only people who may see that
field see which path it was. A step that someone skipped says so. Everything
that a step changed has the name of the campaign next to it. When someone [left early](#who-leaves-early), it says which
rule that was. For a rule about a sensitive field, the same people see it. When a colleague
[took this person out](contacts.md#take-someone-out-of-a-campaign), it says who did that.

## As a list

**List** at the top shows the same steps under each other, with the steps of a path further in. On a phone, a campaign opens like this.

## Rename, duplicate and delete

These are in the menu of a campaign. For a copy you choose again what starts it.

Stop a campaign before you delete it. For 30 days you can restore it from the [bin](bin.md#campaigns). It then comes back stopped,
with all its versions and results. People who were still in it do not go on.

When you delete an email, a form, a segment or a contact field, Vocator first says which campaigns use it. The step stays in the
campaign, and gets a mark. While the campaign is live, you cannot delete them.

## Keyboard

| Keys                                           | What they do                                                                 |
| ---------------------------------------------- | ---------------------------------------------------------------------------- |
| Arrow keys                                     | Go to another step. On the canvas, up and down go to the path above or below |
| **Home**, **End**                              | Go to the start or the last step                                             |
| **Enter**                                      | Change the step                                                              |
| **Escape**                                     | Go back from the settings to the step                                        |
| **Alt** + an arrow key                         | Move the step, also to another path                                          |
| **Tab**                                        | Go to the plus after the step                                                |
| **Delete**                                     | Remove the step                                                              |
| **Ctrl** + **C**, **Ctrl** + **V**             | Copy the step, and paste it after the selected one                           |
| **Ctrl** + **D**                               | Duplicate the step                                                           |
| **Ctrl** + **Z**, **Ctrl** + **Shift** + **Z** | Undo and redo                                                                |

On a Mac, use **⌘** for **Ctrl** and **⌥** for **Alt**.
