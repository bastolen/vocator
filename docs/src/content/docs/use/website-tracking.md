---
title: Website tracking
description: See which pages of your websites people open, and follow visitors who agree.
sidebar:
  order: 8
---

Put a small script on your websites, and Vocator counts how often people open each page. At first it only counts: it uses
no cookies and does not keep who it was. After someone agrees, it can also [remember their visits](#follow-visitors).

Website tracking is off until you switch it on. Everyone whose [role](roles.md) may see the general settings finds it
in **Settings**, under **Website tracking**.

## Set it up

1. Add your websites under **Websites**. Only these can send views, and an empty list allows none. `example.com` also
   allows `www.example.com` and `shop.example.com`.
2. Switch on **Website tracking**, and save.
3. Copy the code under **Put this on every page**, and paste it on every page of your website, just before `</head>`.
4. Open a page of your website in a private window. The website is then in the list **Seen on**.

Most website builders have a place for code on every page, often called "header code" or "custom code".

### With Google Tag Manager

1. Make a new tag of the type **Custom HTML**, and paste the code in it.
2. Choose **All Pages** as the trigger.
3. Publish the container.

It does no harm when the script is on a page twice. The second one does nothing.

### With a Content Security Policy

When your website sends a `Content-Security-Policy` header, allow the address of Vocator in `script-src` and in
`connect-src`. The first line of the code is an inline script. You can leave that line out when your website never calls
`vo` itself.

## What counts

Vocator counts a view when a page opens. It also does so when your website shows another page without loading one, as
many modern websites do. It keeps the address of the page and its title, and one number for every day.

What comes after a `?` or a `#` in an address is never sent, because it can say something about a person.

These do not count:

- Search engines and other programs that say what they are
- The IP addresses under **IP addresses to leave out**, such as the one of your office. Only administrators see that list
- Colleagues who are signed in to Vocator, on your landing pages and on websites with the same domain as Vocator. On
  other websites a browser does not tell Vocator who is signed in, so leave out the IP address of your office for those
- What comes above the most views per minute, which is 1,200 from one IP address and 120 from one visitor whom Vocator
  follows, until you change it

Of each website, Vocator counts at most 10,000 different pages.

One person who opens a page three times counts three times. A day starts at midnight in the
[time zone](segments.md#time-zone) of Vocator.

## Follow visitors

After someone agrees, Vocator can remember their visits: which pages they opened, when, and on which website. Pages belong
to the same visit until half an hour goes by without a new one. Someone whom Vocator does not know yet becomes an
[anonymous visitor](contacts.md#anonymous-visitors) in your contacts.

The script works in one of three modes:

| Mode     | What happens                                                                |
| -------- | --------------------------------------------------------------------------- |
| `off`    | Nothing counts, and Vocator stores nothing                                  |
| `count`  | The view counts for the page. Vocator does not store who it was             |
| `follow` | The view counts, and the visit belongs to a contact or an anonymous visitor |

Under **When a page opens** you choose what the script does until it hears something else:

- **Count right away** starts with `count`.
- **Wait for the website** starts with `off`.
- **Follow everyone** starts with `follow`, without asking. In the EU you have to ask people first, so only choose this
  when other rules apply to you.

A browser can say that its user does not want to be followed, with Global Privacy Control or Do Not Track. With **Follow
everyone**, those views only count. When the person agrees on your website, that answer goes first.

## Pass on permission

Vocator has no cookie notice of its own. The one on your website asks, and passes on the answer with one line:

```js
vo('mode', 'follow'); // This person agreed
vo('mode', 'count'); // This person did not agree, or changed their mind
vo('mode', 'off'); // Do not even count
```

You can call it at any moment, also before the script has loaded. The newest answer counts, and the browser remembers it
for the next pages. The page that someone already opened belongs to the visit too.

When someone changes their mind, call `vo('mode', 'count')` or `vo('mode', 'off')`. The cookie goes right away, and
Vocator does not recognize that browser any more. Earlier visits stay with the contact until they are too old, or until
someone deletes the contact.

### From Google Tag Manager

1. Find out which event your cookie notice sends when someone agrees. Its documentation says so.
2. Make a trigger of the type **Custom Event** with the name of that event.
3. Make a tag of the type **Custom HTML** with this trigger and this code:

   ```html
   <script>
     window.vo =
       window.vo ||
       function () {
         (vo.q = vo.q || []).push(arguments);
       };
     vo('mode', 'follow');
   </script>
   ```

4. Do the same with `'count'` for the event when someone refuses or withdraws it.

### What the rules ask

This is a summary and not legal advice. The Dutch privacy authority explains it in its
[rules for cookie notices](https://www.autoriteitpersoonsgegevens.nl/themas/internet-slimme-apparaten/cookies/vuistregels-heldere-cookiebanners)
(in Dutch) and on its [page about cookies](https://www.autoriteitpersoonsgegevens.nl/en/themes/internet-and-smart-devices/cookies).
For following people it comes down to this:

- Ask first, and say that visits are linked to a person.
- Do not tick anything in advance, and make refusing as easy as agreeing.
- Let people change their mind as easily, from every page.
- Say in your privacy statement which cookies there are and how long they stay.

### The cookies

The script sets these on the domain of your website, so they also work on its subdomains. Both stay for a year.

| Cookie            | What is in it                                     | When                                  |
| ----------------- | ------------------------------------------------- | ------------------------------------- |
| `vocator_visitor` | A random number. Vocator only stores a hash of it | Only while Vocator follows someone    |
| `vocator_choice`  | `follow`, `count` or `off`                        | After your website calls `vo('mode')` |

Safari deletes a cookie of a script after 7 days without a visit, and sometimes sooner. When Vocator has an address under
the domain of your website, such as `vocator.example.com` for `example.com`, its server sets `vocator_visitor` again with
each page. Your landing pages then also know the same visitors and their answer.

## Recognize people

Someone who agreed is an anonymous visitor at first. Vocator recognizes them, only after they agreed, when they:

- **send a form with an email address or external ID.** The browser then belongs to that contact.
- **click a link in an email** that [counts clicks](emails.md#clicks) and goes to one of your websites or landing pages. The
  link gets a code, `?vo=…`, that works once and for an hour. The script takes it out of the address right away.

The visits from before then go to the contact too, and the anonymous visitor is gone. The timeline says how Vocator
recognized someone.

A [form](forms.md) without an email address and external ID goes to who the browser belongs to. That can also be an
anonymous visitor. The answers then stay with the entry: they change nothing about the contact, and never subscribe someone
to emails again. This works for a form that is on your website with the script or on a landing page. A form in a frame, or
with your own HTML, only knows the visitor when Vocator has an address under the domain of your website.

When two people share a browser, it belongs to who last sent a form with their own details. Earlier visits stay with the
other person. A link in an email never takes a browser away from another contact, so a forwarded email changes nothing for
someone whom Vocator already knows. Whoever opens a forwarded link first in a new browser can look like the person who got
the email, until they send a form.

## In the timeline

The [timeline](contacts.md#timeline-and-notes) of a contact has one line for each visit, such as "Visited example.com, 5 pages".
Next to it is where this person came from: an email, another website, or a link with `utm_campaign` or `utm_source` in it. **Show
visit** opens the pages with their times, and the device. It shows the first 50 pages. Whoever may see the contact sees this.

The timeline also says when and on which website someone agreed or withdrew it, and how Vocator recognized them.

### What Vocator stores

| About                | What Vocator stores                                                                       | What it never stores                  |
| -------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------- |
| Page                 | The address and the title                                                                 | What comes after the `?`              |
| Where they came from | The name of the other website, the UTM values in the address, and the email with the link | The full address on the other website |
| Device               | Computer, phone or tablet, browser, system, `User-Agent` header and languages             | A fingerprint of the device           |
| IP address           | Without the last part, such as `203.0.113.0`, and a hash made with your `SECRET`          | The full address                      |

This is only stored for someone whom Vocator follows. Only administrators see this **Anonymized IP address**, and nobody sees the
hash. The languages are those of the browser, and never change a field of the contact.

To delete the visits of one contact, see [Delete website visits](contacts.md#delete-website-visits).

## In segments and campaigns

You can make [rules](segments.md#website-visits) about the pages that someone visited, their last visit, the UTM values that
they came from, and their device. They work in segments, in the filter above the contacts, and in campaigns. The step
[**Wait until**](campaigns.md#wait-until) can also wait for a visit to a page. To start a
[campaign](campaigns.md) after a visit, let it start with a segment that has such a rule.

## How long visits stay

- Visits stay for two years. Change it under **Days that visits stay**.
- An anonymous visitor goes 90 days after their last visit, with all their visits, unless they sent a form. Change it
  under **Days that anonymous visitors stay**.

The command [`visit:clean-up`](../install/commands.md#clean-up-visits) deletes them, so put it on a schedule. The views per
page stay, because nothing in them is about a person. The devices go together with the visits. When you delete a contact,
their visits go too.

## Send views yourself

With `vo` your website can send a view at any moment, such as for each step of an order on one page:

```js
vo('view');
vo('view', { address: '/order/step-2', title: 'Your details' });
```

Without an address or a title, it uses those of the page that is open. If your website sends every view itself, switch
that website off under **Count page views automatically**. Otherwise, pages count twice.

When something is wrong, such as a website that is not in the list, the console of the browser says so.

## Landing pages

[Landing pages](pages.md) of Vocator get the script by themselves, and you do not have to add their address to the list.
Each one shows its own [views](pages.md#views). When you do not want the script on a page, switch off **Load the tracking
script** in its **Details**. Its views then still count.

While website tracking is on, landing pages follow the same rules as your websites about what does not count. With **Wait
for the website**, a landing page counts nothing until a script on it allows that.

## In `.env`

Each setting can also be in `.env` on the server. See [Settings](../install/settings.md). What is there cannot be changed
on the screen.
