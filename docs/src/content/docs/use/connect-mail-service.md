---
title: Connect your mail service
description: Let your mail service tell Vocator which emails arrived, came back, were opened or were marked as spam.
sidebar:
  order: 6
---

Your mail service knows what happens to an email after Vocator sent it. When it tells Vocator, you see in the
[results](emails.md#results) how many emails arrived, and Vocator stops sending to addresses that do not work. Set this up
before you send marketing emails.

| What it tells                | What Vocator does with it                                                                                                                                                             |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Arrived                      | The time is in the timeline of the contact, and the number and the people are in the results                                                                                          |
| Came back, or marked as spam | [Stops sending](contacts.md#addresses-that-do-not-work) to that person, and [pauses a broadcast](emails.md#the-automatic-pause) when there are many                                   |
| Unsubscribed at the service  | Unsubscribes the contact                                                                                                                                                              |
| Opened                       | Counts it when Vocator did not see an open itself. The timeline then says "Reported by" with the name of the service. This follows [your choice for opens](email.md#opens-and-clicks) |

An email to a mailbox that does not exist can count as arrived until it comes back. Vocator then takes it out of that number.

Vocator does not save the IP address or the device from a report.

## The address

Every mail service that you add has an address of its own. You find it in **Settings**, under **Email**, when you open the
mail service. It looks like this:

```
https://vocator.example.com/webhooks/mail/<service>/<secret>
```

- It has to start with `https://`.
- Your mail service has to reach it from the internet. When your own web server, firewall or a login page is in front of
  Vocator, let everything under `/webhooks` through. The [list of IP addresses](../install/ip-addresses.md) in Vocator
  itself does not stop reports.
- It stays the same, so you set this up once.

:::caution
The address has a secret in it. Only give it to your mail service. Only people who may change the email settings see it.
:::

## Mailjet

Open Mailjet in Vocator and choose **Turn on reports**. Vocator tells Mailjet where the reports go, with the key that is
saved. When Mailjet already sends them to something else, Vocator changes nothing and says so. When only opens go somewhere
else, those stay there, and Vocator gets all the others.

Did you turn the reports on before Vocator could hear about opens? Choose **Turn on again** once.

Mailjet can replace the address behind the unsubscribe button of an inbox with its own. Vocator only hears that someone
used it through these reports.

### By hand

You can also fill in the address at Mailjet yourself, in the settings for events (**Event API**):

1. Copy the address from Vocator.
2. Fill it in for the events sent, open, bounce, blocked, spam and unsub. Leave click empty.
3. Tick **Group events** for each of them. Mailjet then sends many reports at once, which is much less work for your server.

### Opens at Mailjet

For emails to contacts, Vocator leaves it to your Mailjet account whether Mailjet follows opens. You choose that in the
account settings of Mailjet. With tracking off, Vocator still counts opens itself. Do not
count on reports of opens when you choose anonymous tracking there.

## Amazon SES

Amazon sends its reports through its Simple Notification Service (SNS).

1. In Amazon SNS, make a **standard** topic in the same region as your SES.
2. Add a subscription to that topic, with the protocol **HTTPS** and the address from Vocator. Leave **raw message
   delivery** off. Vocator checks that it comes from Amazon, and confirms it by itself.
3. In Amazon SES, open the identity that you send from. Under **Notifications**, choose this topic for bounces,
   complaints and deliveries.

### Opens at Amazon

These notifications do not tell about opens. For that you also need a configuration set:

1. In Amazon SES, make a **configuration set**.
2. Add an **event destination** to it, with the event **Opens** and the same SNS topic.
3. Open the identity again, and choose this configuration set as its **default configuration set**.
4. Check that the [policy of your key](email.md#amazon-ses) is the one of now. With an older one, emails still go out, but
   Amazon does not follow their opens.

You can add bounces, complaints and deliveries to the event destination too. A report that comes in twice counts once.

## SMTP

A mail server has no reports, so there is no address. Let the emails that come back go to
[a mailbox for bounces](email.md#with-smtp-a-mailbox-for-bounces). You then do not know which emails arrived, or who marked one
as spam.

## A plugin

A [plugin](../plugins/add.md) that adds a mail service decides what it can tell. Its page shows a button or the steps, when it
supports reports. Do you make one? Read [Tell what came back](../plugins/email.md#tell-what-came-back).

## Test it

1. Make a contact with your own address, and [send it an email](emails.md#send-it-to-a-contact).
2. Open the mail service in Vocator. After a few minutes it says when the last report came in.
3. Look at the timeline of the contact. Under the email it says **Arrived at** with the time.

## Who sees who opened

Vocator counts opens itself, with a small picture in the email. When your mail service follows opens too, it adds a picture
of its own. It then sees who opened an email, also when you chose **Only totals** or **Off** in Vocator, because that choice is
about what Vocator keeps. Turn off tracking at the service when you do not want that.

With **Only totals**, Vocator gives the service a code without a name along with each email. When the service tells about an
open, Vocator uses up that code to add one to the total. It does not save who it was.

Vocator turns off the tracking of clicks at the service for every email, and that of opens for every email that is not to a
contact, such as one with a link to sign in.

## Nothing comes in

Did at least 20 emails to contacts go out more than a day ago, and did no report come in since? The page of the mail service then
says so. Look at these one by one:

| What can be wrong                         | How to find out                                                                                                                                   |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| The reports are not turned on             | Choose **Turn on again**, or look whether the address at the service is exactly the one in Vocator                                                |
| The service cannot reach Vocator          | Open the address in a browser on your phone, without wifi. "Not found" is right, because it is only for reports. A page that does not load is not |
| A firewall or login page is in front      | You then see that page in place of "Not found". Let `/webhooks` through                                                                           |
| The certificate is not right              | Your browser warns about it. A mail service then sends nothing                                                                                    |
| Amazon: the subscription is not confirmed | In Amazon SNS it says **Pending confirmation**. Choose **Request confirmation** again                                                             |
| Amazon: raw message delivery is on        | Turn it off in the subscription                                                                                                                   |
| Another region or identity                | The topic, the identity and the region in Vocator belong together                                                                                 |

A report that Vocator refuses is in the log of the server, with the reason.

When Vocator is down for a while, the service tries again: Mailjet for a day, and Amazon for at most an hour. Reports from a
longer time do not come any more, so numbers can be missing for that time.
