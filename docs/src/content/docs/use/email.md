---
title: Email
description: Choose the mail services and senders for the emails that Vocator sends.
sidebar:
  order: 6
---

Vocator sends invitations, links for a new password, codes to sign in and messages about the security
of an account, and [emails to contacts](emails.md#send-it-to-a-contact). Choose what sends them in **Settings**, under **Email**. Without that, administrators
copy the links and pass them on themselves, and nobody can email a contact.

## Set it up

1. Choose what to send with, and fill in what belongs to it:
   - **SMTP** works with [any mail server](#smtp).
   - **Amazon SES** works with [a key of Amazon](#amazon-ses).
   - **Mailjet** works with [an API key](#mailjet).
   - A [plugin](../plugins/add.md) can add more.
2. Fill in the sender. The service has to allow this address.
3. Choose **Save**. Vocator first sends a test email to your own address. Without a change, it
   sends nothing.
4. Check that the email arrived.

The page then shows this sender and mail service. Add more of both when you need them.

Vocator only saves settings that it could send that email with. If sending does not work, it says why,
and keeps using the settings that you had. What you typed stays on the screen. Correct it, or choose
**Back to the saved settings**.

You can do this 20 times in an hour. Vocator can ask for your password first.

## Senders

A sender is a name and an email address, with the mail service that sends its emails. Add as many as you like with **Add
sender**. Several senders can use the same mail service, which has to allow each address. Open one to change it, or to see
its [domain check](#domain-check). Every change of a sender sends a test email first.

An email chooses its sender in its [details](emails.md#details-of-an-email). One that does not choose comes from a default
sender. With more than one sender, choose them on the tab **Defaults**, under **Default senders**:

- **For marketing emails**
- **For service emails**, which are also the invitations, codes to sign in and other emails of Vocator itself.

Google advises to use different addresses for the two. When people mark a newsletter as spam, your service emails then
suffer less from it. It works best with another domain for each, such as `news.example.com`.

You can delete a sender that is not a default. Vocator says how many emails chose it. Those come from the default sender
after that. Emails that went out stay as they are.

## Mail services

Choose **Add mail service** for another one, also of the same kind, such as two accounts of Mailjet. Give it a name to
tell them apart. You fill in its first sender at the same time.

You can delete a mail service when no sender uses it. Vocator then forgets its keys. Reports that still come in about
emails that it sent do not count any more.

## Domain check

Gmail, Yahoo and Outlook.com look at three things before they trust an email. They ask all three of large senders, and
Outlook.com refuses emails without them from 5,000 a day. Vocator checks them for the domain of each sender, without
sending an email. You see the result when you open the sender:

| Part  | What it does                                         |
| ----- | ---------------------------------------------------- |
| SPF   | Says which servers may send for your domain          |
| DKIM  | Signs each email, so nobody can change it on the way |
| DMARC | Says what inboxes do with fakes of your domain       |

When something is not right, Vocator shows which record to add at the company that manages your domain. It looks again
when you open the page and the last check is more than ten minutes old, when you choose **Check again**, and with the
command [`domain:check`](../install/commands.md#check-the-domain). The dashboard shows what is wrong too.

The check never stops an email. Choose **Dismiss** when you know better. That warning then stays away for everyone, until
the result changes.

### DMARC

Vocator suggests the strongest setting, `p=reject`, which makes inboxes refuse fakes. A weaker one counts as right too.

:::caution
`p=reject` also stops other emails from your domain when their SPF or DKIM is not right, such as those of your invoices or
your website. Check those first.
:::

A domain such as `news.example.com` without a DMARC record follows the one of `example.com`.

### With Amazon SES and Mailjet

These services tell Vocator themselves whether SPF and DKIM are right. For Amazon SES, the key needs
[one more right](#amazon-ses) for that. Without it, sending works, and SPF and DKIM are **Not known**.

Amazon SES takes care of SPF with its own domain. When you set up a custom MAIL FROM domain there, Vocator checks that one.

### With SMTP

Vocator looks up SPF in the DNS. It cannot see whether the servers of your mail provider are in the record, so ask your
provider what has to be in it.

Only your mail server knows the name of its DKIM record. Your provider can tell you, or look in an email that you got from
that server: the header `DKIM-Signature` has `s=mail` and `d=example.com`, and the name is then
`mail._domainkey.example.com`. Fill it in under **DKIM**.

For the [unsubscribe button of an inbox](emails.md#the-link-to-unsubscribe), the signature has to cover the headers
`List-Unsubscribe` and `List-Unsubscribe-Post`. Look whether both are behind `h=` in `DKIM-Signature` of a marketing email.
OpenDKIM leaves out the second one, until you add this to `opendkim.conf`:

```
SignHeaders *,+List-Unsubscribe,+List-Unsubscribe-Post
```

## Sending speed

On the tab **Defaults**, **Sending speed** says how fast emails to contacts go out, for all [broadcasts](emails.md#send-it-to-segments)
together. It starts at 10, and can be from 1 to 1,000. Your mail service says how many it takes. Amazon SES shows it as
the maximum send rate.

An email that you send to one contact does not wait for this.

:::tip
Inboxes do not know a new domain yet, and can put many emails at once from it in the spam folder. Start with a small
[segment](segments.md) of people who know you well, and send to more people each week. Vocator has no limit for this.
:::

## Frequency limit

With a **Frequency limit** on the tab **Defaults**, nobody gets too many marketing emails. You choose the most emails, and in how many days. With 2
emails in 7 days, a third [broadcast](emails.md#send-it-to-segments) skips someone who already got two in those days. The
limit is off at first.

- Today counts as the first day, and days start at midnight in the [time zone](segments.md#time-zone) of Vocator. So with
  1 email in 7 days, a newsletter that goes out every Monday always goes to everyone.
- All marketing emails count, also the ones to one contact and from plugins. [Service emails](emails.md#marketing-or-service)
  do not count, and always go out.
- [Campaigns](campaigns.md#email) skip nobody. Someone waits at the email until they can get one again.
- An email that you send to one contact yourself goes out, also above the limit. So do emails from plugins and apps.
- Before sending a broadcast you see how many people reached the limit, and afterwards how many were skipped. They do not get the
  email later.

## Test mode

With test mode, only addresses that you allow get email. Everything else works as usual, so you can try campaigns and
broadcasts with real contacts. It is meant for a [copy of your Vocator](../install/safe-copy.md). Administrators turn it on under
**Settings**, **Email**, on the tab **Test mode**. Everyone who is signed in then sees a bar at the top of every screen.

### Who can get email

| Type              | Who it allows                                                   |
| ----------------- | --------------------------------------------------------------- |
| `ada@example.com` | Only this address                                               |
| `example.com`     | Every address at this domain                                    |
| `*.example.com`   | Every address at its subdomains, such as `ada@news.example.com` |

Capitals make no difference. With an empty list, nobody gets email.

The list counts for all emails to contacts, for replies to forms, for tests of an email, and for messages to colleagues, such as
about a new form entry. Emails from apps and plugins follow it too. These always go out: invitations, links for a new password, codes
to sign in, messages about security, and the test email of a mail service to your own address.

### What happens to the others

- The [timeline](contacts.md#timeline-and-notes) of the contact says that the email was not sent, because test mode is on.
- In a campaign, they go on as if the email was sent. At **Wait until** they wait the full time, and then take the path for people
  who did not react.
- Before sending a broadcast you see how many people get it. Afterwards, **Held back by test mode** has its own number.
- The email does not count as sent, in the results or for the [frequency limit](#frequency-limit).

### Data to other systems

Test mode also stops the step [Tell a system](campaigns.md#tell-a-system) and plugins that send data with Vocator. The contact goes on,
and the timeline says that nothing was sent. With **Also send data to other systems**, it goes out as usual, but only to
the [allowed hosts](campaigns.md#allowed-hosts).

A plugin can also make a connection of its own. Vocator cannot stop that, so such a plugin has to
[look at test mode itself](../plugins/make.md#test-mode).

### Turn it off

Vocator says how many live campaigns and broadcasts would go on for real people. **Pause them first** is on, and you then start
each one again yourself. Nothing that was held back is sent afterwards. A broadcast that started in test mode stays a test
until its end.

You can also set test mode in [`.env`](../install/settings.md). When you turn it off there, Vocator always pauses them.

## Opens and clicks

On the tab **Defaults** you choose what Vocator counts in emails to contacts. [Results](emails.md#results) says how it does that.

- **Opens:** **Per person** says in the [timeline](contacts.md#timeline-and-notes) of a contact when they opened an
  email. **Only totals** says how many people did, but not who. That is how Vocator starts. With **Off**, emails have
  nothing in them that counts opens.
- **Clicks in new emails:** whether a new email starts with following clicks. A change does not touch the emails
  that are there already.

An email can differ from both, under **Advanced** in its [details](emails.md#details-of-an-email). In some countries you
need permission before you count what a person opens or clicks. Look at the rules that apply to you.

## SMTP

Fill in what your email provider gives you: the server, port, username and password. If you have one
line that starts with `smtp://` or `smtps://`, choose **SMTP URL** and paste it.

| Security | When to choose it                                 |
| -------- | ------------------------------------------------- |
| TLS      | Encrypted from the start, usually on port 465     |
| STARTTLS | Switches to encryption first, usually on port 587 |

Vocator does not send anything without encryption, except to a mail server on the same computer. For a
Vocator in Docker, every mail server is on another computer.

## Amazon SES

1. Open Amazon SES in the region that you want to use, and verify the domain or address of the sender
   there. Each region has its own list.
2. Make a user in IAM that is only for Vocator, without access to the console, and give it this policy.
   It can then send email from this one address, [turn off tracking](#tracking) for each email, see whether
   your domain is right for the [domain check](#domain-check), and nothing else:

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Effect": "Allow",
         "Action": "ses:SendEmail",
         "Resource": "*",
         "Condition": { "StringEquals": { "ses:FromAddress": "vocator@example.com" } }
       },
       {
         "Effect": "Allow",
         "Action": "ses:ApplyTrackingConfigurationOverrides",
         "Resource": "*",
         "Condition": {
           "StringEquals": {
             "ses:OpenTrackingEnabled": "DISABLED",
             "ses:ClickTrackingEnabled": "DISABLED"
           }
         }
       },
       {
         "Effect": "Allow",
         "Action": "ses:GetEmailIdentity",
         "Resource": "*"
       }
     ]
   }
   ```

3. Make an access key for this user, and fill in the region, access key ID and secret access key in
   Vocator.

:::note
A new account is in the sandbox of Amazon SES. It then only sends to addresses and domains that you
verified there, and at most 200 emails in 24 hours. So first verify your own address, or the test email
does not arrive. To send to everyone, choose **Request production access** in Amazon SES. Amazon
answers within 96 hours, for each region apart.
:::

## Mailjet

1. Mailjet cannot limit what a key may do, so make a subaccount that is only for Vocator. You find it
   in your account settings, under **API Key management**.
2. Add the domain or address of the sender with that subaccount, and validate it. Each key has its own
   senders.
3. Fill in the API key and secret key in Vocator.

## Bounces and spam reports

Some emails come back later, for example because the address does not exist. Others are marked as spam. Your mail
service can tell Vocator, which then [stops sending](contacts.md#addresses-that-do-not-work) to those people. That
matters: inboxes and mail services block senders who go on.

| Service                                             | Refused right away | Comes back later, or marked as spam                                                           |
| --------------------------------------------------- | ------------------ | --------------------------------------------------------------------------------------------- |
| SMTP                                                | Yes                | Comes back later: yes, with [a mailbox](#with-smtp-a-mailbox-for-bounces). Marked as spam: no |
| Amazon SES                                          | Yes                | Yes, after the steps below                                                                    |
| Mailjet                                             | Yes                | Yes, with one button                                                                          |
| A [plugin](../plugins/email.md#tell-what-came-back) | Yes                | When the plugin supports it                                                                   |

Amazon SES, Mailjet and plugins have their own address for reports, which you find when you open it. The service has to reach Vocator from
the internet, at an address with `https://`. Reports come in under `/webhooks`.
When your own web server or firewall limits who can reach Vocator, leave that part open. The
[list of IP addresses](../install/ip-addresses.md) in Vocator itself does not stop them.

### With SMTP: a mailbox for bounces

A mail server sends an email back when it cannot arrive. Vocator can read the mailbox where those emails come in:

1. Make a mailbox at your email provider that is only for this, such as `bounces@example.com`.
2. In Vocator, open the mail service and choose **Set up mailbox**.
3. Fill in the address, and the IMAP server, username and password of the mailbox. Vocator tries them before it saves them.
4. Put the command [`bounce:read`](../install/commands.md#read-the-mailbox-for-bounces) on a schedule.

From then on, every email from this service has that address as its return address. People do not notice: they still see the
sender, and their replies go there. The mail server has to allow the address, so send a test to yourself. For SPF, choose an
address at the domain of the sender.

Vocator reads the emails that came in since the last time, and the first time those of the last 7 days. It only opens
messages of mail servers, and never changes or deletes anything. Empty the mailbox yourself now and then.

| Provider      | What to know                                                                                                     |
| ------------- | ---------------------------------------------------------------------------------------------------------------- |
| Google        | Needs 2-step verification and an app password. An administrator can have turned those off                        |
| Microsoft 365 | Does not work, because Microsoft does not allow IMAP with a password any more. Use a mailbox at another provider |

A mail server never tells who marked an email as spam. Bounces that do not follow the standard for these messages
(RFC 3464) are left out.

### With Mailjet

Choose **Turn on reports**. Vocator tells Mailjet where the reports go, with the key that is saved. When Mailjet already
sends them to something else, Vocator changes nothing and says so.

Do this before you send marketing emails. Mailjet can replace the address behind the unsubscribe button of an inbox with
its own, and Vocator only hears that someone used it through these reports.

Were the reports turned on before version 0.1.0? Choose **Turn on again** once, because older versions did not ask for the
reports about unsubscribing.

### With Amazon SES

Amazon sends its reports through its Simple Notification Service (SNS):

1. In Amazon SNS, make a **standard** topic in the same region as your SES.
2. Add a subscription to that topic, with the protocol **HTTPS** and the address that Vocator shows. Leave **raw message
   delivery** off. Vocator checks that it comes from Amazon and confirms it by itself.
3. In Amazon SES, open the identity that you send from. Under **Notifications**, choose this topic for bounces,
   complaints and deliveries.

The page of the mail service then says when the last report came in.

:::caution
The address for reports has a secret in it. Only give it to your mail service. Only people who may change the email
settings see it.
:::

## Tracking

With Amazon SES and Mailjet, Vocator turns off their tracking of clicks and opens. So the links to sign in do not go
through a server that counts them. In emails to contacts, [Vocator itself](#opens-and-clicks) can count them, and other
companies do not get to know it.

## Passwords and keys

Vocator encrypts the password or secret key and never shows it again. Leave the field empty to keep it.
When you change the other settings of that service, fill it in again.

:::caution
Whoever manages the mail server or the account of the service can read every email of Vocator, with the links to sign in. Only give
the permission to change it to people you would also trust as an administrator.
:::

## When Vocator could not save

| Vocator says                              | What to check                                                                   |
| ----------------------------------------- | ------------------------------------------------------------------------------- |
| It cannot be reached, or does not answer  | The name and the port. Some hosting companies block these ports                 |
| There is no safe connection               | The security and the port that belongs to it, and the certificate of the server |
| It refuses the username or password       | Some providers want a separate password for apps                                |
| It refuses the sender or your own address | Whether your provider lets you send from this sender                            |

With another service than SMTP:

| Vocator says                             | What to check                                                                                               |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| It cannot be reached                     | What you filled in, such as the region, and whether your server may connect to `https://` addresses         |
| It refuses the key                       | Both parts of the key, and whether it is still active. Also the clock of your server, which has to be right |
| The key may not send from this sender    | The rights of the key. For Amazon SES, the whole policy, with exactly this address                          |
| It does not send from this sender yet    | Whether the address or domain is verified there. For Amazon SES, in this region                             |
| It does not send to your own address yet | Whether your account is still in the [sandbox](#amazon-ses)                                                 |
| It takes no more emails for now          | The limits of your account                                                                                  |

## You cannot change it

The mail service or sender is then in the file `.env` on the server, and the list says **In .env**. You can still add
others next to it. See [Settings](../install/settings.md#email).

## Who can see and change it

Only administrators, until you give a [role](roles.md) the permission. The
[activity log](activity.md) says who added, changed or deleted a sender or mail service, but not which settings changed. It also says who dismissed a warning about the
domain, and what the name of the DKIM record became.
