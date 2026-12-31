---
title: Where the code is
description: The folders of the repository and how a request goes through them.
sidebar:
  order: 2
---

| Folder       | What is in it                                                                            |
| ------------ | ---------------------------------------------------------------------------------------- |
| `server`     | The API, the command line and the plugin loader. Node.js runs the TypeScript as it is    |
| `web`        | The screens, in React                                                                    |
| `ui-kit`     | The [components](components.mdx), colours and type that Vocator and every plugin use     |
| `plugin-kit` | What connects a plugin to Vocator: the build, the server part and calls to the API       |
| `emails`     | The emails that Vocator itself sends, such as invitations, made with React Email         |
| `docs`       | [This site](documentation.md)                                                            |
| `website`    | [The website vocator.app](documentation.md#the-website-vocatorapp), made with Astro      |
| `examples`   | An example plugin, an example [theme](themes.md) and [the test plugin](#the-test-plugin) |

## The server

`server/src/app.ts` puts everything together, and is the best place to start reading.

- **Database.** PostgreSQL, through [Kysely](https://kysely.dev). Names are `role_id` in the database
  and `roleId` in the code. Changes to the tables are in `server/src/migrations`. Never change one that
  has been released, but add a new one.
- **Login.** [Better Auth](https://www.better-auth.com), set up in `auth.ts`.
- **Permissions.** A feature adds its permissions to `corePermissions` in `permissions.ts`, and uses
  `allow` and `reach` in its routes, just like [a plugin](../plugins/permissions.md).
- **Settings.** Something that people can set in `.env` and in Vocator goes through `settings.ts`, with one
  rule for both. See `smtp.ts` for an example. A new name also goes in `.env.example`,
  and in `server-status.ts` when the Server page may show its value. Otherwise it counts as a secret there.
  Docker Compose passes on everything in `.env`.
- **Email.** `mail.ts` has the interface for a way to send, and `smtp.ts` is one with its own form. One with only
  a few fields, such as `ses.ts`, looks just like [that of a plugin](../plugins/email.md).
  Those are the kinds. What someone set up is in `mail_services`, with its settings in `settings` as `mail.<id>`, and who
  emails come from is in `mail_senders`. What is in `.env` has the id `env` and is in neither. An email that says no
  `sender` gets the default for its `kind`, and `find` in `mail.ts` decides that.
- **Addresses.** Everything for users is under `/auth`, with its data under `/auth/api`. `/api/v1` is
  the [API](../api/start.md) for other systems. `redirects.ts` decides what a visitor sees first.
- **Crashes.** `web/src/error-boundary.tsx` catches them: around each screen, each plugin and all of Vocator.
  `web/src/error-page.tsx` is the page that shows then, and uses nothing around it. `crashes.ts` writes the crash in the log.
  `broken-page.ts` has the page for visitors. It is made ahead, because the database may be what is away.
- **Setup.** `setup.ts` has the [steps after installing](../install/setup.md), and `web/src/setup` their screens. A step
  has no settings of its own: it saves those of the settings pages, and is done when they are set. `crontab.ts` writes the
  same lines as `install.sh`, and `install.test.ts` checks that.
- **Sending.** Every email to a contact goes through `send` in `sending.ts`, also those of plugins. It keeps each one
  in the table `sent_emails`, with what was filled in, and the finished HTML is there only once for everyone.
- **Broadcasts.** `broadcasts.ts` has the steps from planned to sent. When one starts, `broadcast-people.ts` adds a
  waiting row to `sent_emails` for everyone who gets it, in one query. From then on `sending.ts` does the work, so a
  broadcast can stop at any moment and go on. `email-pace.ts` spreads emails over time, with the pace in the database
  because several servers and commands share it. `email-limit.ts` counts the marketing emails of someone, once when a
  broadcast starts and again right before their email goes out.
- **Links that start with a merge tag.** `addressOf` in `email-render.ts` makes the address for one person, and
  `web-address.ts` checks what they have in the field. `sent-values.ts` says who may see which address opened.
- **Opens and clicks.** `email-clicks.ts` has the links under `/r` and decides whether a person clicked. With only
  totals, the code for the open is in `email_open_codes`, with no way back to who got the email. `email-results.ts`
  counts everything for the screens.
- **Links that were fixed.** Finished HTML never changes, so `email_link_fixes` has the new address for each email and
  place, and a click looks there first. `email-links.ts` saves a fix, `link-places.ts` finds the places of a link, and
  `link-fixes.ts` takes fixes along to new finished HTML. `link-content.ts` changes the address in the live version and
  the draft. `pattern-links.ts` finds out which links are in a synced pattern, and `pattern-fixes.ts` changes them
  everywhere.
- **Bounces.** `mail-reports.ts` takes the reports of mail services under `/webhooks/mail`, and `bounces.ts` decides what
  they change. The mail provider reads them, such as `ses.ts` with `sns.ts` for the signature of Amazon. Everything finds
  its email with `service_id`, which is the id in `mail_services` and the id that the service gave. An open goes to
  `email-clicks.ts`, which counts it when Vocator did not see one itself. With only totals it finds the total with the code
  from `email_open_codes`, and never looks up who got the email.
- **Domain check.** `domain-records.ts` judges the records in the DNS, and `domain-check.ts` keeps the last result for each
  domain and mail service, with the warnings that someone dismissed. A mail provider with `checkDomain` answers for SPF
  and DKIM itself.
- **Unsubscribing.** `setContactable` in `unsubscribing.ts` is the only way to change who gets emails, so the timeline
  always says why. `unsubscribe-page.ts` is the page for people, and `unsubscribe-line.ts` adds the line to an email.
- **Contacts.** `contacts.ts` has the routes, and the rules for a shared email address are in the database
  itself, in the migration, so an import cannot go around them. Searching is a `POST`, because names and email
  addresses do not belong in an address or a log.
- **Contact fields.** `contact-fields.ts` has the routes, `contact-field-groups.ts` has the groups and the order, `field-values.ts` checks what someone fills in, and
  `field-types.ts` is also for the screens. The values are in `contacts.fields`, as JSON by the name of the field.
- **Timeline.** `contact-events.ts` adds what happens with a contact, and `timeline.ts` has the routes for it and for
  notes. Everything that changes a contact, or happens to one, goes in it: what it was, and who did it or what caused
  it, in a few words. That also counts for what Vocator does by itself, and for many contacts at once. Add it in the same
  transaction, with `addEvent` or in the same query. The value of a sensitive field is never in it.
  `timeline-runs.ts` finds the segments that belong in one item. On the screen, `web/src/contacts/timeline.tsx` says
  for each kind of event what happened in `useItem`, and who did it or what caused it in `useReason`.
- **The bin.** What people delete keeps its row, with a time in `deleted_at`, and `bin_items` says who did it. So every query for a
  list, a choice or a page has `where('deletedAt', 'is', null)`. Each kind has a `BinKind` next to its routes, such as
  `formInBin`, which restores it or deletes it for good. `bin-content.test.ts` checks that a deleted item is nowhere.
- **Categories.** `category-kinds.ts` has every kind of item that can be in a category: those of Vocator and those of plugins.
  `category-links.ts` is for features that have such items, for a copy and for the API. A trigger takes an item of Vocator
  out of its categories when it is deleted. On the screen, `web/src/categories/tools.tsx` has the field and the filter.
- **Filters and segments.** Both use the same rules. `rules.ts` has their shape and is also for the screens, and
  `rule-query.ts` makes a query of them, with `email-events.ts` and `visit-events.ts` for what people did. `segments.ts` has the routes. `segment-updates.ts` finds out who is in a
  segment, and only runs from the command `segment:update`.
- **Scores.** `scores.ts` has the routes for scores and their levels. `changePoints` in `score-points.ts` is the only way to
  give a contact points. It also keeps the day for the graph, adds a line when the level changes, and skips who is left
  out of scores. Points change at the moment that something happens, and are never counted again from the timeline. What
  gives points can put them as `points` in the details of its own event, and the timeline then shows them small on
  that line. `changeScores` in `change-scores.ts` is for the API and plugins, by the names of scores.
  The rules that give points are in `point-rules.ts`. Whatever a rule can be about calls `give` there, in the transaction of
  what happened. `score_rule_contacts` only keeps the last day that a rule counted for someone, and nothing for a rule that
  counts every time. The points go on the line in the timeline that is there already.
  `score-rules.ts` is about something else: the rules of segments about points and levels, and the order of the list of
  contacts. `score-uses.ts` finds everything that uses a score.
- **Many contacts at once.** `bulk-changes.ts` works in small parts and keeps in the database how far it is. At most
  500 contacts are done right away, and the command `bulk-change:run` does more.
- **Commands on a schedule.** The server never works in the background. Work that can take long has a command in
  `background-commands.ts`, and people choose when it runs. `runOnce` in `run-once.ts` makes sure that it runs once at a
  time. Do such work in small parts, each in its own transaction, so an interrupted command can go on.
  `commands.ts` has the name and description of every command, for `--help` and for the page in the settings.
- **API.** `public-api.ts` checks the key, the limit and the permission of an app, and sends the answer.
  `api-requests.ts` brings the requests of Vocator together from files such as `api-contacts.ts` and `api-users.ts`, made in the same way as [those of a plugin](../plugins/api.md), and
  `api-document.ts` describes them all. Every error is in `api-errors.ts`. The pages about them on this site are made
  from these files. `apps.ts` has the routes for the screens about apps.
- **OAuth.** `oauth.ts` lets Better Auth make the codes and tokens. It reads the apps from the view `oauth_clients`, and
  Vocator checks the secrets itself. The other addresses that Better Auth has for this stay closed. Whether a token
  still works, and for whom, is in `letIn` of `public-api.ts`, with every request.
- **Find anything.** `search.ts` asks every group at the same time, with a limit of a second for each, and `search-groups.ts` has
  the groups of Vocator. A new kind of item with a name needs a group there. `search-text.ts` decides what matches and what
  comes first, also in the browser. `web/src/search` has the rest: screens, settings and what someone can start. A new
  setting needs its name in `screens.ts`. What people search for never goes in a log.
- **Duplicates.** `duplicates.ts` compares contacts, with `fuzzy.ts` for what does not matter, such as accents,
  and `duplicates-routes.ts` has the routes. `merge-contacts.ts` makes one contact of two. A new table with something
  about a contact also needs a place there, or merging loses it. Details from another system come in through
  `save-contact.ts`.
- **Import.** `imports.ts` has the routes, `import-files.ts` adds the pieces to a file and reads it, and
  `import-work.ts` checks and saves a few hundred rows at a time, each part in its own transaction. At most 500 rows are
  done right away, and the command `import:run` does more.
- **Files.** They are in the folder of `FILES_DIR`, in `pictures`, `documents` for PDFs, and `imports`. The imports are never
  public. `files.ts` writes and reads them. A picture gets its file before its row. When a row goes away, PostgreSQL
  writes the name of its file in `deleted_files`, and `removeDeletedFiles` deletes it after that transaction. So never
  delete a file in another way.
- **Library.** `library.ts` has the routes for pictures and PDFs, and `media.ts` gives them to visitors, with fixed headers. A
  file from outside always goes through `picture-file.ts` first, which makes a new picture of it, or through `pdf-file.ts`. Its
  address in `media_files` is not where it is on the disk, because another file can come at an address. A block has the ID of a picture.
  `media_old_ids` says which address a deleted one had, so `findPictures` gives the one that is there now. Always use that, and
  never look for the ID yourself. `email_html_files` has which files are in finished HTML. `media-uses.ts` finds everything with a file, and
  `media-switch.ts` puts another address everywhere. Something new that can have a picture or a link needs a place in both.
- **Patterns.** An email points to a synced pattern, and `withPatterns` in `patterns.ts` puts its blocks in
  that place just before the HTML is made. A deleted pattern stays in the database until nothing points to
  it, so `readContent` can still give its blocks.
- **Forms.** `form-content.ts` says what a form is made of, and `form-problems.ts` what still has to be done before
  someone can publish it. The contact fields that a question can fill are there too, in `fillable`. The builder is in
  `web/src/forms`. It shares the blocks, columns, dragging, undo and toolbar with the editor for emails: those are in
  `web/src/editor`, and know nothing about emails or forms.
- **Form entries.** Visitors use `/e/forms`, in `form-routes.ts`, without a cookie or a session. `form-page.ts` makes the
  page, `form-answers.ts` reads what came back, and `form-visits.ts` has the token and the spam checks.
  `form-conditions.ts` decides which questions someone gets. The browser runs the same function as the server.
  `form-entries.ts` saves the entry first, and gives it to a contact in a second transaction. A mistake there never
  loses the entry.
- **Forms on a website.** `form-run.js` makes a form work in a browser. The page of the form has it, and so does
  `/e/form.js`, which `form-embed.js` turns into the script for websites. With a theme, that script puts the form in a
  shadow root, where the styles of the website cannot come. `form-layout.css` says where everything is, `form-theme.css`
  how it looks, and `form-style.ts` makes the values for it from a theme. `form-place.ts` decides which websites may show
  forms, and `form-websites.ts` is the setting for that. Everyone can ask for a form, so nothing about a contact may ever be in the answer.
- **Personal pages.** `personal-pages.ts` puts the code behind links in emails that go to a page with merge tags, and reads
  who a visitor is from it. The code is `page_code` in `sent_emails`, apart from the code of the email itself. The finished
  HTML of a page is the same for everyone, with places for the merge tags in it.
- **Landing pages.** `page-content.ts` says what a page is made of, with the blocks of an email, and which addresses are
  free. A new address of Vocator itself, directly behind the domain, also has to be refused there. `page-render.ts` makes
  the HTML without MJML, and `pages.ts` has the routes and serves the pages. Publishing stores the HTML, so a visit only
  looks it up. Pages share their domain with the screens, so a script on a page could act as whoever is signed in. That
  is why each page has a Content Security Policy that allows only its own styles, and why all styles are in one
  `<style>`. The editor is that of emails, and `InPageContext` tells it that it shows a page.
- **Website tracking.** `vo.js` is the script for websites, and `tracking.ts` serves it at `/vo.js` and counts what it sends to
  that same address. Everyone can send something there, so it checks the website, the limit and the length of everything,
  and the answer never says anything about who looks. `website-visits.ts` stores the visits of a browser that is followed,
  and only has a hash of the number in its cookie. `devices.ts` stores the device of a visit, a click or an open. `visitors.ts` gives a browser to a contact, after a form or a link in an email. `tracking-settings.ts` has the settings, and `tracking-routes.ts` the
  routes for the screen.
- **Campaigns.** `campaign-content.ts` says what a campaign is made of: the start, and the steps after it. What a kind of
  step does is in `campaign-steps.ts`, where the steps of Vocator use the same interface as those of plugins. On the
  screen that is `web/src/campaigns/steps.tsx`. Vocator places the steps itself, so a campaign stores no positions. The
  canvas and the list are two views of the same steps, in `editor.tsx`. A split is the last step of its list, and each
  of its `paths` has a list of its own. With `to`, a path goes on at a step of another one. `campaign-paths.ts` walks
  along them and refuses circles, and `editing.ts` has every change that someone can make.
- **Runs of campaigns.** Putting a campaign live stores its steps as a version that never changes, in `campaign-live.ts`.
  A run is one contact who goes through one version, and `campaign-runs.ts` moves it. Sending a form only stores the run, in
  the same transaction as the entry. The command `campaign:run` does the steps. A run knows its next step and when that
  is due, so the command only has to look for what is late. `campaign-work.ts` has what each step of Vocator does. A step
  that changes a contact is in `campaign-changes.ts`. It works in the transaction that brings the run to its next step, so it
  happens once, also when the server stops halfway.
  Joining a segment only leaves a line in `campaign_kept_starts`, in `campaign-segments.ts`, so an update of a large
  segment never waits for a campaign. The command makes the runs from those lines, and from what was kept during a pause.
  `campaign-waits.ts` has the conditions of **Wait until** and **Split on an email**. Nothing happens at the moment of a click or an
  entry: each time, the command asks the database once per step who can go on. Only what happens in a plugin is stored, in
  `campaign_run_events`, for the runs that have a step for it.
  A pause changes nothing in the runs: the command leaves them alone. `campaign-pauses.ts` pauses a campaign by itself
  and does what is planned, and `campaign-failures.ts` is for steps that do not work.
  What another system sends with a start is in `campaign-events.ts`, which also learns the names and types for the editor.
  `campaign-control.ts` has what both a colleague and an app can do with a campaign.
  **Tell a system** is in `campaign-system.ts`. Its secret headers are in a table of their own, in `campaign-secrets.ts`, and the
  campaign only has their ids. Every request to an address that someone filled in goes through `outgoing.ts`, which only
  goes to the allowed hosts. Never use `fetch` for that.
  `campaign-results.ts` counts what came of a version from the runs and their steps, so there are no counters to keep up to
  date. A step of a plugin gets the same numbers as one of Vocator.
  A run on the route for suspected spam has an entry and no contact, so it goes away with the entry. `campaign-spam.ts` checks
  that its steps work without a contact. On the canvas, that route and the normal one are the two paths of the start.
- **Warnings before publishing.** `email-warnings.ts` finds them in the finished HTML, so patterns, code and blocks of
  plugins count too. What keeps an email from being published is in `findProblems` of `email-content.ts`.
- **Finished HTML.** `finished-html.ts` keeps the HTML of published versions, each only once. A version can
  have several over time, and the newest is what people get. HTML never changes. Start with `lockHtml` in
  every transaction that adds or deletes some, so publishing an email and a pattern at the same time works.
- **The address of a visitor.** Always use `request.ip`. `app.ts` fills it in for `/auth` and
  `/api`, from the header that an administrator chose. A new part outside those has to be added there.
- **IP addresses.** An email about what someone else did has their name, and never an IP address. Screens behind the
  permission for **Activity** may show one.

## The screens

- **Words** are in `words.ts`, in English and Dutch, and never in a component.
- **Parts of plugins** come from `plugin-parts.tsx`. A page that shows a place for them uses the same list for its
  own parts, such as the columns of contacts.
- **Data** comes in through `useApi` and `Content`, which show loading, empty, failed and no access in
  the same way everywhere.
- **Lists** keep their order, filters and page in the address with `useListAddress`, so people can share them.
  What someone searches for goes after the `#`, which a browser never sends to a server.
- **A form** can have an address of its own and still open as a dialog over the page where someone was. Open it with
  `useOpenOver`, and give it a route for the dialog and one for the page in `app.tsx`. `FormScreen` shows both, and
  `useKeepTyped` asks before someone loses what they typed.
- **Dialogs** have three widths: `small` for a question, `medium` for a form or a list, and `wide` for something to
  look at, such as pictures. On a phone they all fill the screen.
- **Everything** works with the keyboard and a screen reader, from right to left, in light and dark,
  and on a phone.

## The test plugin

`examples/test-plugin` uses everything that a plugin can add. It does nothing useful, and only shows what is broken
before a release. `check-image.sh` also installs it in the Docker image. It is not in the image itself, so never install
it on a server that people use. To see how to make a plugin, look at `examples/hello`.

When you add something new for plugins, use it in the test plugin too. `server/src/test-plugin.test.ts` fails until you
do.

To try it yourself, stop `pnpm dev`, run these commands and start it again:

```bash
pnpm --filter vocator-plugin-test build
pnpm dev:plugin:add ./examples/test-plugin
```

Do the same after a change in the plugin.

- **Email.** Choose **Test plugin: keep emails** in the settings for email. It sends nothing, and shows the emails under
  **Kept emails**. An address that starts with `bounce@` does not work, and the key `wrong` is refused.
- **Spam.** An answer in a form with `test-plugin-spam` is spam. You can choose another word in the settings
  of the test plugin.
- **Hold back.** A contact with **Test: hold back emails** on gets no emails.
