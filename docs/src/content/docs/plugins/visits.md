---
title: Website visits
description: React to a visit, add visits from an app, and tell Vocator who a visitor is.
sidebar:
  order: 6
---

With [website tracking](../use/website-tracking.md), Vocator knows which pages people open once they agreed to that. A
plugin can use those visits, and add more. What a plugin adds goes the same way as what the script sends, so it is in the
timeline, in segments and in campaigns too.

## Do something after a visit

```ts title="src/server.ts"
whenContactVisits(async ({ contactId, website, at, page, event }) => {
  if (event?.name === 'Added to basket') {
    await tellShop(contactId, event.details.product);
  }
});
```

It runs for each page and each [event](../use/website-tracking.md#events), right after Vocator saved it. The visitor does
not wait for it, and an error only goes to the log. When Vocator stops at that moment, it does not run.

- `page` has the `address`, the `title`, the `source` that someone came from, and what was in `utm`.
- `event` has a `kind`, the `address` of the page, a `name` and `details`. The kinds are `bottom`, `link`, `download`,
  `search`, and `event` for what a website or a plugin sends itself.
- `contactId` can be an anonymous visitor, who has no details yet. The column `known` of `contacts` then is `false`. As soon
  as Vocator knows who it is, that visitor becomes a part of the contact.

## Add a visit

An app on a phone does not have the script. Its server can tell your plugin what people do, on a route of your own:

```ts title="src/server.ts"
await addVisit({
  contactId,
  website: 'app.example.com',
  page: { address: '/courses/pottery', title: 'Pottery course' },
});
await addVisit({
  contactId,
  website: 'app.example.com',
  at: new Date('2027-01-14T09:30:00Z'),
  event: { name: 'Finished a lesson', details: { lesson: '4' } },
});
```

- The `website` has to look like the name of a website, also for an app, because people choose it in the rules of segments.
  It does not have to be in the list of websites in the settings.
- Everything within 30 minutes of each other is one visit. With `at`, you can add something that happened earlier.
- Call it after your transaction.
- `whenContactVisits` runs for these too, with the id of the plugin in `plugin`. Skip your own ones there, or it never stops.

:::caution
Only add visits of people who agreed that you follow them. Vocator cannot see that for an app.
:::

## Tell who a visitor is

When your plugin knows who uses a browser, for example after someone paid, it can say so. The page asks the script for the
number of the browser, and sends it to your plugin:

```js title="On the website"
const visitor = window.vo?.visitor?.();
```

```ts title="src/server.ts"
await recognizeVisitor({ visitor, contactId, website: 'shop.example.com' });
```

There is no number while Vocator may not follow this person, so then there is nothing to send. The earlier visits of an
anonymous visitor go to the contact, and the timeline says that your plugin recognized them.

Only do this when you are sure who it is, such as after signing in or paying. Someone can type the email address of another
person in a form.

A website without a plugin can do the same with [a signature](../use/website-tracking.md#signed-in-customers).

## While website tracking is off

`addVisit` and `recognizeVisitor` then do nothing, and give `false`. `recognizeVisitor` also gives `false` for someone who
does not want to be followed any more.

## Send another mode on a landing page

The script of a [block for landing pages](page-blocks.md) can tell the tracking script what someone chose, for example in a
cookie bar:

```js title="src/page/index.js"
window.vo ??= function vo() {
  (vo.q ??= []).push(arguments);
};
window.vo('mode', 'follow');
```

See [Pass on permission](../use/website-tracking.md#pass-on-permission) for the modes.
