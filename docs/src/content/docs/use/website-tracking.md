---
title: Website tracking
description: See which pages of your websites people open, and follow visitors who agree.
sidebar:
  order: 8
---

Put a small script on your websites, and Vocator counts how often people open each page. At first it only counts: it uses
no cookies and does not keep who it was. After someone agrees, it can also [remember their visits](#follow-visitors).

Website tracking is off until you switch it on. Everyone whose [role](roles.md) may see the general settings finds it
in **Settings**, under **Websites**.

## Set it up

1. Choose **Edit** next to **Websites**, and add yours. Only these can send views, and an empty list allows none. `example.com` also
   allows `www.example.com` and `shop.example.com`.
2. Choose **Edit** next to **Website tracking**, and switch it on.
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
[anonymous contact](contacts.md#anonymous-contacts) in your contacts.

The script works in one of three modes:

| Mode     | What happens                                                                |
| -------- | --------------------------------------------------------------------------- |
| `off`    | Nothing counts, and Vocator stores nothing                                  |
| `count`  | The view counts for the page. Vocator does not store who it was             |
| `follow` | The view counts, and the visit belongs to a contact or an anonymous contact |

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

Someone who agreed is an anonymous contact at first. Vocator recognizes them, only after they agreed, when they:

- **send a form with an email address or external ID.** The browser then belongs to that contact.
- **sign in on your website**, when it [tells Vocator](#signed-in-customers) who they are.
- **click a link on another of your websites** where Vocator already knows who they are. See [Several domains](#several-domains).
- **click a link in an email** that [counts clicks](emails.md#clicks) and goes to one of your websites or landing pages. The
  link gets a code, `?vo=…`, that works once and for an hour. The script takes it out of the address right away.

The visits from before then go to the contact too, and the anonymous contact is gone. The timeline says how Vocator
recognized someone.

A [form](forms.md) without a Vocator ID, email address and external ID goes to who the browser belongs to. For a normal
contact, the answers stay with the entry: they change nothing about the contact, and never subscribe someone to emails again.
An anonymous contact does get the answers. This works for a form that is on your website with the script or on a landing page. A form in a frame, or
with your own HTML, only knows the visitor when Vocator has an address under the domain of your website.

When two people share a browser, it belongs to who last sent a form with their own details. Earlier visits stay with the
other person. A link in an email never takes a browser away from another contact, so a forwarded email changes nothing for
someone whom Vocator already knows. Whoever opens a forwarded link first in a new browser can look like the person who got
the email, until they send a form.

## Several domains

Each domain has its own cookies. When someone whom Vocator follows clicks a link from one of your websites to another one
in the list, the script puts a code behind the address, `?vo=…`. That code works once and for five minutes, and says that it is
the same visitor. The script on the other website takes it out of the address right away. The same happens with a link to
a [landing page](pages.md) when Vocator has another domain than your website.

- **Your other website** still asks people itself. Vocator only follows someone there after they agree there too, or with
  **Follow everyone**. Then the visits on both websites belong to the same visitor.
- **A landing page** takes over the answer from your website, because it has no cookie notice of its own.

Changing their mind counts for the website where someone does it. The subdomains of one website share their cookies, so
links between those stay as they are. The script contains the list of your websites, so anyone who opens it can read
them.

## Events

Besides pages, Vocator can remember what someone does on your website. It only does so for people whom it
[follows](#follow-visitors), so usually after they agreed. What someone did before that is not kept.

The script notices this by itself. Each has its own switch in the settings, next to **What the script notices**:

| Event                         | When                                                                                                       | What Vocator stores                                       |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| **Scrolling to the bottom**   | Someone has seen 90% of the page. Once each time that it opens, and not for a page that needs no scrolling | The page                                                  |
| **Links to other websites**   | A click on a link to another domain. A subdomain of your website is not another website                    | The address of the link, without what comes after the `?` |
| **Downloads**                 | A click on a link to a file, such as a PDF, or one with the attribute `download`                           | The address of the file, without what comes after the `?` |
| **Searches on your websites** | A page opens with `q`, `s`, `search`, `query` or `keyword` in its address                                  | That someone searched                                     |

What people search for is off at first, because they can type something personal there, such as a name. Switch on **What
people search for** to store it too.

### Send your own events

One line of code sends an event with a name, and with values when you want:

```js
vo('event', 'added to cart', { product: 'Mug', price: 9.95 });
```

A name has at most 100 characters. An event can have 20 values of at most 500 characters. Do not put anything in it that
Vocator may not know about a person.

In Google Tag Manager, put that line in a tag of the type **Custom HTML**, with the first line of the code from the
settings before it, as in [Pass on permission](#from-google-tag-manager).

An event counts for the most views per minute too. You can use this next to Google Analytics. Both scripts work on the
same website.

## Signed-in customers

When people can sign in on your website, it can tell Vocator who they are. The visits of that browser then belong to
their contact, also those from before. It only works for someone whom Vocator [follows](#follow-visitors).

Anyone can type the email address of someone else in their browser, so your server has to sign it:

1. An administrator presses **Make a key** in the settings, under **Signed-in customers**, and copies it. Nobody can see it again.
2. Keep that key on your server, and never in the code of a page.
3. On your server, write who it is as JSON, and sign that text with the key, with HMAC-SHA256.
4. Put both on the pages for customers who are signed in, and pass them on:

   ```js
   vo('identify', person, signature);
   ```

This is how a server makes them. In Node.js:

```js
import { createHmac } from 'node:crypto';

const person = JSON.stringify({ externalId: '10442', email: 'eva@example.com' });
const signature = createHmac('sha256', process.env.VOCATOR_KEY).update(person).digest('hex');
```

In PHP:

```php
$person = json_encode(['externalId' => '10442', 'email' => 'eva@example.com']);
$signature = hash_hmac('sha256', $person, getenv('VOCATOR_KEY'));
```

Pass on `person` as the same text, letter for letter, because the signature is about that. Use the function of your website
that writes a text safely in a script, such as `json_encode` in PHP.

Vocator looks for the contact in this order, and stops at the first one that it finds:

| In the JSON  | What it is                                                                                                |
| ------------ | --------------------------------------------------------------------------------------------------------- |
| `id`         | The Vocator ID, also of an anonymous contact                                                              |
| `externalId` | The external ID                                                                                           |
| `fields`     | [Fields](contact-fields.md) that are unique, such as `{ "customer_number": "10442" }`. Others do not work |
| `email`      | The email address                                                                                         |

When two contacts share the value, it does not say who it is, and Vocator looks at the next one. Someone who is not in
Vocator yet stays an anonymous contact. Vocator does not add them, because they did not ask for your emails. When your
website [adds the contact](../api/contacts.md) itself, the next page recognizes them.

After **New key**, the old one stops working right away. Vocator only stores the key encrypted.

## In the timeline

The [timeline](contacts.md#timeline-and-notes) of a contact has one line for each visit, such as "Visited example.com, 5 pages".
Next to it is where this person came from: an email, another website, or a link with `utm_campaign` or `utm_source` in it. **Show
visit** opens the pages and [events](#events) with their times, and the device. It shows the first 50 pages and the first 50 events. Whoever may see the contact sees this.

An [app](apps.md) can read the visits too, with [a permission of its own](../api/contacts.md#website-visits).

The timeline also says when and on which website someone agreed or withdrew it, and how Vocator recognized them.

### What Vocator stores

| About                | What Vocator stores                                                                       | What it never stores                          |
| -------------------- | ----------------------------------------------------------------------------------------- | --------------------------------------------- |
| Page                 | The address and the title                                                                 | What comes after the `?`                      |
| Event                | What it was, the page and the address of a link or file, or what your website sent        | What someone searched for, until you allow it |
| Where they came from | The name of the other website, the UTM values in the address, and the email with the link | The full address on the other website         |
| Device               | Computer, phone or tablet, browser, system, `User-Agent` header and languages             | A fingerprint of the device                   |
| IP address           | Without the last part, such as `203.0.113.0`, and a hash made with your `SECRET`          | The full address                              |

This is only stored for someone whom Vocator follows. Only administrators see this **Anonymized IP address**, and nobody sees the
hash. The languages are those of the browser, and never change a field of the contact.

To delete the visits of one contact, see [Delete website visits](contacts.md#delete-website-visits).

## In segments and campaigns

You can make [rules](segments.md#website-visits) about the pages that someone visited, their events, their last visit, the UTM values that
they came from, and their device. They work in segments, in the filter above the contacts, and in campaigns. The step
[**Wait until**](campaigns.md#wait-until) can also wait for a visit to a page or for an event. To start a
[campaign](campaigns.md) after a visit, let it start with a segment that has such a rule.

## How long visits stay

- Visits stay for two years. Change it under **Days that visits stay**.
- An anonymous contact goes 90 days after their last visit, with all their visits, unless they sent a form or have a note
  or an owner. Change it
  under **Days that anonymous contacts stay**.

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

### A tag manager on landing pages

Landing pages can load Google Tag Manager or another tag manager. Your cookie bar can then ask for permission on the
landing page itself.

A tag manager can load any script, and a script can do everything that its address may do. So this only works when landing
pages have an address of their own, where nobody can sign in to Vocator:

1. Choose a domain that you do not use yet, such as `pages.example.com`, and
   [point it at Vocator](../install/domain.md#an-address-for-landing-pages).
2. As an administrator, go to **Settings**, **Websites**. Choose **Edit** next to **Address of landing pages**, and
   fill in the domain. Vocator first checks that it answers there. After that, landing pages open at the new address, and links to the
   old one go there by themselves.
3. Paste the code at **Code of your tag manager**. Google Tag Manager gives you two pieces. Only use the first one, for
   the `<head>`.

The code then goes on every landing page. When you do not want it on a page, switch off **Load the tag manager** in its
**Details**. A page that someone opens with their [personal link](pages.md#personal-pages) never gets it, because the
scripts could read the details of that person.

A cookie bar in the tag manager says what someone chose with `vo('mode', …)`, as [on your website](#pass-on-permission).
The function `vo` is already there when the tag manager starts. The script is there too, so do not add it again.

:::caution
The code runs for every visitor of your landing pages. Only administrators can change it, and the
[activity log](activity.md) shows when that happened.
:::

## In `.env`

Each setting can also be in `.env` on the server. See [Settings](../install/settings.md). What is there cannot be changed
on the screen.
