---
title: Make a plugin
description: Add your own screens and features to Vocator.
sidebar:
  order: 2
---

A plugin is an npm package. Copy
[examples/hello](https://github.com/bastolen/vocator/tree/main/examples/hello), which has both parts:

| File                  | What it does                                                                                                                                                                                                                                                |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `package.json`        | `"vocator"` holds the id of the plugin, its title, its place in [the menu](#the-menu), its [permissions](permissions.md) and its [activity](activity.md)                                                                                                    |
| `src/server.ts`       | Exports a function that adds routes to an [Express](https://expressjs.com) router, at `/auth/api/plugins/<id>`                                                                                                                                              |
| `src/screen.tsx`      | Exports a React component, shown at `/auth/plugins/<id>`, [parts and types of fields for contacts](contacts.md), [parts of the dashboard](dashboard.md), [parts of other pages](pages.md), [steps of the setup](setup.md) and [settings pages](settings.md) |
| `src/page.ts`         | Makes your blocks on [landing pages](page-blocks.md#javascript) do something                                                                                                                                                                                |
| `themes/*/theme.json` | [Themes](themes.md) with their templates, which need no code                                                                                                                                                                                                |

Leave out the file you do not need. `vite build` turns them into the `dist` folder that Vocator loads.

## The server

Your function in `server.ts` gets:

| Part                                    | What it does                                                                                                                   |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `router`                                | Only lets in people who are signed in. `request.user` is the one who asks                                                      |
| `allow('hello.greet')`                  | Says who may use a route, here people whose role has [that permission](permissions.md)                                         |
| `db`                                    | The database, through [Kysely](https://kysely.dev). `user_id` in the database is `userId` in the code                          |
| `record(…)`                             | Writes down in the [activity log](activity.md) what someone did                                                                |
| `addMailProvider({ … })`                | Adds [a service to send email with](email.md)                                                                                  |
| `addEmailBlock('course', { … })`        | Adds [a block to the email editor](email-blocks.md)                                                                            |
| `addPageBlock('countdown', { … })`      | Adds [a block to landing pages](page-blocks.md)                                                                                |
| `addEmailPattern('new-course', { … })`  | Adds [a pattern to the email editor](email-blocks.md#patterns)                                                                 |
| `addFormQuestion('mood', { … })`        | Adds [a question for forms](form-questions.md)                                                                                 |
| `addFormAction('card', …)`              | Adds [something that happens after someone sent a form](form-actions.md)                                                       |
| `addCampaignStep('call', { … })`        | Adds [a step for campaigns](campaign-steps.md)                                                                                 |
| `startCampaigns(db, 'ordered', { … })`  | [Starts campaigns](campaign-starts.md) for a contact                                                                           |
| `giveScorePoints(db, 'ordered', { … })` | [Gives the points](score-rules.md) of the rules in scores that are about this                                                  |
| `callSystem({ address, … })`            | [Sends a request to another system](campaign-steps.md#send-something-to-another-system), only at a host that is allowed        |
| `readTestMode()`                        | Says whether [test mode](#test-mode) is on                                                                                     |
| `addSpamCheck('links', …)`              | Adds [a check for spam](form-questions.md#look-for-spam) in what people send with a form                                       |
| `addContactField({ … })`                | Adds [a field to contacts](contacts.md#add-a-field)                                                                            |
| `addContactEvent(db, { … })`            | Adds something to [the timeline of a contact](contacts.md#add-to-the-timeline)                                                 |
| `checkFieldType('stars', …)`            | Checks the values of [a type of field](contacts.md#add-a-type-of-field)                                                        |
| `saveContact(…)`                        | Adds or changes [a contact](contacts.md#save-a-contact), by the duplicate rules                                                |
| `changeScores(db, id, { … })`           | Changes [the scores](contacts.md#change-scores) of a contact. `readScores(db)` says which there are                            |
| `setContactable(…)`                     | [Unsubscribes or blocks](email.md#unsubscribe-someone) a contact, or takes that back                                           |
| `addComparison('words', { … })`         | Adds [a way to compare](contacts.md#add-a-way-to-compare) in duplicate rules                                                   |
| `addContactRule('orders', …)`           | Adds [a rule for segments](contacts.md#add-a-rule-for-segments)                                                                |
| `addContactEventRule('bought', { … })`  | Adds [a rule that counts what people do](contacts.md#count-what-people-do)                                                     |
| `addImportSource('customers', { … })`   | Adds [a source to import contacts from](contacts.md#add-an-import-source)                                                      |
| `addExportFormat('json', …)`            | Adds [a kind of file to export contacts to](contacts.md#add-an-export-format)                                                  |
| `addDashboardPart('latest', { … })`     | Adds [a part to the dashboard](dashboard.md)                                                                                   |
| `addAttention('unpaid', { … })`         | Adds [something to Needs attention](dashboard.md#add-to-needs-attention) on the dashboard                                      |
| `addPlanned('deliveries', { … })`       | Adds [lines to what is planned for a contact](contacts.md#add-to-what-is-planned)                                              |
| `addCategoryKind('products', { … })`    | Lets people put [your items in categories](categories.md)                                                                      |
| `addBinKind('course', { … })`           | Lets people [restore](bin.md) what they deleted in your plugin                                                                 |
| `addSearchGroup('orders', { … })`       | Adds [results to Find anything](search.md)                                                                                     |
| `addSetupStep('connect', { … })`        | Adds [a step to the setup](setup.md)                                                                                           |
| `addServerCheck('connection', …)`       | Adds [a line to the server check](setup.md#add-a-line-to-the-server-check) of the setup                                        |
| `addApiRequest('orders', { … })`        | Adds [a request to the API](api.md)                                                                                            |
| `addMergeValues('workshop', …)`         | Fills in [merge tags](email-blocks.md#merge-tags) of your own                                                                  |
| `sendEmail({ … })`                      | Sends [an email to a contact](email.md#send-an-email-to-a-contact)                                                             |
| `holdBackEmails(…)`                     | Can [stop an email](email.md#hold-an-email-back) right before it goes out                                                      |
| `addEmailWarning('sale', …)`            | Adds [a warning](email.md#warn-before-an-email-is-published) before someone publishes an email                                 |
| `fixEmailLink({ … })`                   | Gives [a link](email.md#fix-a-link) in sent emails another address                                                             |
| `whenEmailSent(…)`                      | Runs [after an email](email.md#do-something-after-an-email) went out. There are also `whenEmailClicked` and `whenEmailBounced` |
| `whenContactVisits(…)`                  | Runs after [a visit to your website](visits.md)                                                                                |
| `addVisit({ … })`                       | Adds [a visit](visits.md#add-a-visit) to a contact                                                                             |
| `recognizeVisitor({ … })`               | Tells [who a visitor is](visits.md#tell-who-a-visitor-is)                                                                      |
| `addContactAction('gift', …)`           | Adds [an action for many contacts](contacts.md#add-an-action-for-many-contacts)                                                |
| `whenContactsMerge(…)`                  | Moves [what you keep about a contact](contacts.md#contacts-on-the-server) when two are merged                                  |
| `contactWasActive(db, id)`              | Says that a contact [did something](contacts.md#contacts-on-the-server) themselves                                             |
| `currentContactId(db, id)`              | Gives [the id of a contact](contacts.md#contacts-on-the-server) after a merge                                                  |
| `migrate({ … })`                        | Creates and changes [your own tables](tables.md)                                                                               |

Check input with [Zod](https://zod.dev). Vocator answers with status 400 when it does not match.

:::caution
Start every route with `allow`. If one has none, your plugin does not start, and the page Plugins
says which route it is.
:::

### Test mode

In [test mode](../use/email.md#test-mode), only allowed addresses get email, and nothing goes to other systems. `sendEmail` and
`callSystem` look at that themselves. When your plugin makes a connection of its own, such as with `fetch`, ask Vocator first:

```ts title="src/server.ts"
const { sendsData } = await readTestMode();
if (!sendsData) {
  return;
}
```

`sendsData` is whether data may go to other systems now, and `isOn` whether test mode is on. Ask it every time, because an administrator can change it while
your plugin runs.

## The screen

`@vocator/ui-kit` has the components, so your screen looks like the rest of Vocator without any CSS.
[Components](../develop/components.mdx) shows them all, with a guide for plugins and a whole screen to
copy. `@vocator/plugin-kit` connects your screen to Vocator, such as `api` to call the server.

- `useUser()` tells who is signed in, and `useUser().may('hello.greet')` what they may do. That only
  hides things, so always protect the route as well.
- When your screen crashes, Vocator shows a page with the name of your plugin and a button to try again. You do not have
  to make one yourself.
- Keep names, email addresses and other details of people out of the messages of your errors. After a crash, the message goes in
  [the log of Vocator](../install/crashes.md).
- Leave out `/auth` in a link to a screen of Vocator.
- Vocator has i18n support, with English and Dutch, and follows WCAG 2.2 AA. Please do the same.
- Browsers only load scripts, styles and data from Vocator itself. Get data from elsewhere in
  `server.ts`, and put images in your plugin.
- [Dot](../use/account.md#dot) can be in your list too, as long as nothing was made in it yet:
  `<Empty dot icon={FileIcon} title="No courses yet" />`. Who turned Dot off sees your icon. For something that is deleted, use
  `dot="look"`. Leave Dot out after a search or a filter without a result, and in tabs, dialogs and side panels.
- For something of your own, import a CSS file and use Vocator's values, such as
  `var(--color-action)`. Tailwind classes do not work in plugins.

## The menu

Your screen is in the menu under **Plugins**, with the title of your plugin. With `"menu"` in `package.json` you
choose another place:

```json title="package.json"
"vocator": {
  "id": "courses",
  "title": "Courses",
  "menu": {
    "category": { "title": "Learning", "titles": { "nl": "Leren" } },
    "items": [
      { "title": "Courses", "titles": { "nl": "Cursussen" } },
      { "path": "teachers", "title": "Teachers", "titles": { "nl": "Docenten" }, "permission": "teachers.view" }
    ]
  }
}
```

| Part         | What it does                                                                                                                              |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `category`   | A category of Vocator, `"contacts"`, `"content"` or `"plugins"`, or your own with a `title`. Plugins with the same title share a category |
| `items`      | More than one item, or one with another title. Without it, there is one item with the title of your plugin                                |
| `path`       | The part of your screen that opens, here `/auth/plugins/courses/teachers`. Without it, your first screen opens                            |
| `permission` | Only shows the item to people with this [permission](permissions.md) of your plugin                                                       |

People who have none of the permissions of your plugin do not see it in the menu. A category without items
is not there.

## Packages

- What `server.ts` uses goes in `dependencies`.
- What `screen.tsx` uses goes in `devDependencies`, because it is built in. So do React and both kits,
  which come from Vocator itself, and icons from [Phosphor](https://phosphoricons.com)
  (`@phosphor-icons/react`).

## Translations

`"titles"` in `package.json` translates the title, also in the menu. [Permissions](permissions.md) have their
own translations:

```json title="package.json"
"vocator": {
  "id": "hello",
  "title": "Hello",
  "titles": { "nl": "Hallo" }
}
```

## Your licence

You choose the licence of your plugin, also a closed one, and you may sell it. Vocator has the GPL, with an
[exception for plugins](https://github.com/bastolen/vocator/blob/main/PLUGIN_EXCEPTION.md) and themes. You can use the
code of the examples too. When you share a changed version of Vocator itself, those changes stay under the GPL.

## Try it

[Run Vocator from the code](../develop/start.md), build your plugin and install its folder:

```bash
pnpm dev:plugin:add ./examples/hello
```
