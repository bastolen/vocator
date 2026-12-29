---
title: Website tracking
description: See which pages of your websites people open.
sidebar:
  order: 8
---

Put a small script on your websites, and Vocator counts how often people open each page. It only counts. It uses no
cookies, stores nothing in the browser and does not keep who it was.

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
- What comes above the most views per minute from one IP address. That is 1,200 until you change it

Of each website, Vocator counts at most 10,000 different pages.

One person who opens a page three times counts three times. A day starts at midnight in the
[time zone](segments.md#time-zone) of Vocator.

## Wait for permission

Under **When a page opens** you choose what the script does at first:

- **Count right away** counts every page that opens.
- **Wait for the website** counts nothing until your website says that it may, for example after someone agrees in your
  cookie notice.

Your website changes this for the page that is open:

```js
vo('mode', 'count');
vo('mode', 'off');
```

Vocator does not remember it, so call it on every page. The page that someone already opened still counts after
`vo('mode', 'count')`.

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
