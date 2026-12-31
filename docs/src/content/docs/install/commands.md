---
title: Commands
description: What you can do in the terminal of the server.
sidebar:
  order: 6
---

Run these in the folder of Vocator, while it runs. With Docker, put `docker compose exec app` in front of each
command, as in the examples below. With your own Node.js, write `pnpm` instead of `vocator`:

| Where                 | For example                                    |
| --------------------- | ---------------------------------------------- |
| With Docker           | `docker compose exec app vocator admin:create` |
| With your own Node.js | `pnpm admin:create`                            |

Both do the same, and `pnpm` works inside Docker too. A command works on the Vocator of the folder that you are in, so
several of them on one server do not get in each other's way.

| Command                                                             | What it does                                                                              | When                                                               |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| [`vocator start`](#start-vocator)                                   | Starts Vocator                                                                            | Never by hand with Docker                                          |
| [`vocator admin:create`](#make-an-administrator)                    | Makes an administrator                                                                    | When no administrator can sign in                                  |
| [`vocator user:two-step:reset`](#take-away-a-second-step)           | Takes away the second step of someone                                                     | When someone lost their phone, passkeys and backup codes           |
| [`vocator ip-list:disable`](#let-every-ip-address-in)               | Switches the list of IP addresses off                                                     | When nobody can open Vocator                                       |
| [`vocator database:migrate`](#update-the-tables)                    | Updates the tables in the database                                                        | Before the first start, after an upgrade and after adding a plugin |
| [`vocator email:send`](#send-emails-that-wait)                      | Sends [broadcasts](../use/emails.md#send-it-to-segments) and emails to contacts that wait | [On a schedule](#run-commands-on-a-schedule)                       |
| [`vocator campaign:run`](#do-the-steps-of-campaigns)                | Does the steps of campaigns whose time has come                                           | On a schedule                                                      |
| [`vocator segment:update`](#update-segments)                        | Finds out who is in each segment                                                          | On a schedule                                                      |
| [`vocator bulk-change:run`](#change-many-contacts)                  | Changes many contacts at once                                                             | On a schedule                                                      |
| [`vocator import:run`](#import-large-files)                         | Checks and imports large files                                                            | On a schedule                                                      |
| [`vocator duplicate:find`](#find-duplicates)                        | Looks for possible duplicates                                                             | On a schedule                                                      |
| [`vocator form:entry:retry`](#try-form-actions-again)               | Tries again what failed after people sent a form                                          | On a schedule                                                      |
| [`vocator form:entry:clean-up`](#clean-up-form-entries)             | Deletes old form entries and suspected spam                                               | On a schedule                                                      |
| [`vocator visit:clean-up`](#clean-up-visits)                        | Deletes old visits of websites and anonymous contacts                                     | On a schedule                                                      |
| [`vocator api:app:notify`](#warn-about-apps)                        | Emails people about apps that stop soon                                                   | On a schedule                                                      |
| [`vocator bounce:read`](#read-the-mailbox-for-bounces)              | Reads which emails came back, with SMTP                                                   | On a schedule                                                      |
| [`vocator domain:check`](#check-the-domain)                         | Checks SPF, DKIM and DMARC of your senders                                                | On a schedule                                                      |
| [`vocator bin:clean-up`](#clean-up-the-bin)                         | Deletes for good what is in the bin for 30 days                                           | On a schedule                                                      |
| [`vocator cleanup:run`](#clean-up)                                  | Deletes what is too old                                                                   | On a schedule                                                      |
| [`vocator plugin:add`, `plugin:list` and `plugin:remove`](#plugins) | Installs, shows and removes plugins                                                       | When you want another plugin                                       |

`--help` after a command explains it, and `vocator --version` says which version you have. **Settings → Server → Commands** in Vocator shows the same commands, when each one ran last
and how long that took. To work on Vocator itself, there are
[other commands](../develop/start.md#all-commands).

## Run commands on a schedule

Vocator never starts these commands by itself, so your server does, for example with cron. The
[install script](quick-start.md) writes the lines in `crontab.txt`, with the folder of your Vocator in them. This adds
them to your crontab:

```bash
(crontab -l 2>/dev/null; cat crontab.txt) | crontab -
```

With the usual 12 times per hour, they look like this:

```bash
*/5 * * * * cd '/path/to/vocator' && /usr/bin/docker compose exec -T app vocator import:run > /dev/null
*/5 * * * * cd '/path/to/vocator' && /usr/bin/docker compose exec -T app vocator bulk-change:run > /dev/null
1-59/5 * * * * cd '/path/to/vocator' && /usr/bin/docker compose exec -T app vocator bounce:read > /dev/null
1-59/5 * * * * cd '/path/to/vocator' && /usr/bin/docker compose exec -T app vocator form:entry:retry > /dev/null
2-59/5 * * * * cd '/path/to/vocator' && /usr/bin/docker compose exec -T app vocator segment:update > /dev/null
3-59/5 * * * * cd '/path/to/vocator' && /usr/bin/docker compose exec -T app vocator campaign:run > /dev/null
4-59/5 * * * * cd '/path/to/vocator' && /usr/bin/docker compose exec -T app vocator email:send > /dev/null
4-59/5 * * * * cd '/path/to/vocator' && /usr/bin/docker compose exec -T app vocator duplicate:find > /dev/null
0 3 * * * cd '/path/to/vocator' && /usr/bin/docker compose exec -T app vocator cleanup:run > /dev/null
30 3 * * * cd '/path/to/vocator' && /usr/bin/docker compose exec -T app vocator form:entry:clean-up > /dev/null
45 3 * * * cd '/path/to/vocator' && /usr/bin/docker compose exec -T app vocator visit:clean-up > /dev/null
0 4 * * * cd '/path/to/vocator' && /usr/bin/docker compose exec -T app vocator bin:clean-up > /dev/null
30 7 * * * cd '/path/to/vocator' && /usr/bin/docker compose exec -T app vocator domain:check > /dev/null
0 8 * * * cd '/path/to/vocator' && /usr/bin/docker compose exec -T app vocator api:app:notify > /dev/null
```

They start one minute after each other, in the order that they need: first what changes contacts, then segments, then
campaigns, and then emails. So an imported contact can get the first email of a campaign within one round. The last six run once a day,
at 3:00, 3:30, 3:45, 4:00, 7:30 and 8:00 in the time zone of the server.

### Change the schedule

Run `crontab -e`, and change the lines there. `crontab.txt` is only a copy.

- **More or less often:** the number behind `/` is the number of minutes between two rounds. For every 10 minutes, change
  each `/5` to `/10`, and keep the numbers in front, so the order stays the same.
- **A command that you do not need:** put a `#` in front of its line. The table below says what then no longer happens.
- **After you moved the folder:** change the folder in each line.

Without Docker, the lines look like this:

```bash
2-59/5 * * * * cd /path/to/vocator && pnpm segment:update > /dev/null
```

Cron looks for programs in only a few folders. If it cannot find `docker`, write the whole path, which
`which docker` shows. For `pnpm` and `node`, add a line above the others with their folders, such as
`PATH=/usr/local/bin:/usr/bin:/bin`.

`> /dev/null` leaves
out what a command says when all is well, so cron only sends an email about an error. A command that could not do
everything ends with exit code 1.

**Each command runs once at a time.** When it starts while the same one is still busy, also on another server with the
same database, the second one says so and stops. Only `segment:update` does that for each segment. So a short time
between two runs does no harm. When a command is interrupted, or the server stops, the next run goes on after the last
part that was saved.

**Settings → Server → Commands** copies the whole command for your installation, with or without Docker. It also shows when each
command ran last, how long that took and whether it failed. While one runs, it
says since when, so you can find one that hangs. A run that stopped because another one was busy does not count.
Vocator keeps only the last run, and never what you typed after the name of a command. You need permission to see the
general settings for this page, and nobody can start a command there.

| Without this command  | What happens                                                                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `email:send`          | Broadcasts in the background and planned ones do not start. An email that the mail service did not take the first time never goes out |
| `campaign:run`        | People start a campaign, but get no step of it. Planned versions do not go live                                                       |
| `segment:update`      | The rules of a segment add and remove nobody                                                                                          |
| `bulk-change:run`     | A change of more than 500 contacts waits. The list of contacts says so                                                                |
| `import:run`          | A file with more than 500 rows waits. The page of the import says so                                                                  |
| `duplicate:find`      | With more than 500 contacts, a new rule finds nothing in the contacts that you have                                                   |
| `form:entry:retry`    | When an action of a form fails, such as an email to a colleague, only **Try again** at the entry runs it again                        |
| `form:entry:clean-up` | Form entries and suspected spam stay in the database, also after the days that you chose                                              |
| `visit:clean-up`      | Visits and anonymous contacts stay in the database, also after the days that you chose                                                |
| `api:app:notify`      | Nobody hears that an app for the API stops soon                                                                                       |
| `bounce:read`         | Vocator keeps sending to addresses that do not work, when you use a mailbox for bounces                                               |
| `domain:check`        | The dashboard does not warn you when the domain of a sender is not right any more. The page of a sender still looks when you open it  |
| `bin:clean-up`        | What people deleted stays in the bin, also after 30 days                                                                              |
| `cleanup:run`         | Old sign-ins, old entries of the activity log, old requests of apps and values of deleted fields stay in the database                 |

:::caution
Always put `cleanup:run`, `form:entry:clean-up` and `visit:clean-up` on a schedule. They delete details of people that you
do not want to keep longer than needed.
:::

## Start Vocator

`vocator start` runs Vocator until you stop it: the server that shows the screens. Work that takes long has
commands of its own. Docker
does this each time Vocator starts, so you never need it there.

It never changes the tables in the database. When those are of another version of Vocator, it stops, and its log says
what to do. With your own Node.js, `pnpm start` does the same.

## Update the tables

```bash
docker compose run --rm app vocator database:migrate
```

Run it before the first start, after an [upgrade](upgrade.md) and after [adding a plugin](../plugins/add.md). It
updates the tables of Vocator and of its plugins, and says how many changes that took. When there is nothing to change,
it changes nothing. When a change does not work, it says why, leaves nothing of it behind, and ends with exit code 1.

This one starts with `docker compose run --rm`, which also works while Vocator does not run.

Until the tables of Vocator are up to date, it does not start, and the other commands stop too. They all name this
command. When only the tables of a plugin are not up to date, Vocator starts without that plugin.

## Make an administrator

```bash
docker compose exec app vocator admin:create
```

It asks for an email address, a name and a password. Use it when no administrator can sign in any
more. Someone who already has an account becomes an administrator and gets the new password.

In a script, use `--link`. It prints a link to choose a password, which works once, for 48 hours:

```bash
docker compose exec -T app vocator admin:create --email you@example.com --name "Your Name" --link
```

## Take away a second step

```bash
docker compose exec app vocator user:two-step:reset --email you@example.com
```

For someone who lost their phone, passkeys and backup codes. It signs them out everywhere, and after
that their password is enough to sign in. An administrator then first adds a new
[second step](../use/security.md).

## Let every IP address in

```bash
docker compose exec app vocator ip-list:disable
```

For when nobody on [the list of IP addresses](ip-addresses.md) can open Vocator any more. It switches the
list off and works within a few seconds, without a restart. People still have to sign in. The list
itself stays, so you can correct it and switch it on again.

The command cannot win from `IP_LIST` in `.env`. It then says to take that line out.

## Send emails that wait

```bash
docker compose exec app vocator email:send
```

This command starts the planned [broadcasts](../use/emails.md#send-it-to-segments) whose moment came, and sends the emails
of all broadcasts in the background. It works until everything is sent, and starting it again in the meantime does
nothing. It never sends faster than the [sending speed](../use/email.md#sending-speed).

Vocator sends an email to one contact right away, also one through the [API](../api/emails.md). When the mail service does not answer or takes no more emails for now,
the email waits. The command tries again after 1, 5, 15 and 30 minutes, and then less and less often, for a day. So run
it often: the install script does it every 5 minutes, and every minute is fine too. It goes on until everything that has to go
now is sent.

When a server stops in the middle of sending an email, nobody knows whether it went out. The timeline of the contact then
says so, and Vocator does not send it again.

It ends with exit code 1 when someone has to change something first, such as a key that the mail service refuses. A broadcast then pauses, and
someone can continue it on the page of the email.

## Do the steps of campaigns

```bash
docker compose exec app vocator campaign:run
```

Does every step of a [campaign](../use/campaigns.md) whose time has come, such as sending an email or choosing a path. It also
ends the campaign for [who leaves early](../use/campaigns.md#who-leaves-early),
puts planned versions live, ends campaigns after their end date, and tells people about a campaign that paused by itself. Run
it often: the install script does it every 5 minutes, and every minute is fine too. It goes on until nothing is due any more, so after a pause it catches up. A step that fails is tried
again after 1, 5, 15 and 30 minutes, and then less and less often, for a day.

When a server stops in the middle of a step, the next run does that step again. An email never goes out twice.

## Update segments

```bash
docker compose exec app vocator segment:update
```

It finds out who fits the rules of each [segment](../use/segments.md) now, and says how many people joined and left.

For one segment, add its name or ID: `segment:update "Active in the Netherlands"`. The segments that it has a rule
about are updated first.

When two updates run at the same time, the second one skips a segment that the first one is busy with.

When the rule of
a plugin is not there, because the plugin is off, the people in that segment stay as they are and the command ends with
an error.

Rules such as **is today** follow the [time zone](../use/segments.md#time-zone) in the settings.

## Change many contacts

```bash
docker compose exec app vocator bulk-change:run
```

It does the [changes of many contacts](../use/contacts.md#change-many-contacts-at-once) that people started. Vocator
does a change of at most 500 contacts right away, and a larger one waits for this command. All changes take turns, 500
contacts at a time, so a small one is ready soon.

## Import large files

```bash
docker compose exec app vocator import:run
```

It checks and [imports](../use/import.md#large-files) files with more than 500 rows, and sends an email to who started an
import when it is done. Vocator does this right away with at most 500 rows.

It saves 300 rows at a time, and all imports take turns. After an interruption, the next one goes on after the last rows
that were saved, and never does a row twice. It ends with exit code 1 when an import stopped by itself.

## Find duplicates

```bash
docker compose exec app vocator duplicate:find
```

It compares contacts for [possible duplicates](../use/duplicates.md): with a rule that is new or different, after
another default country, and when a plugin changed contacts. Vocator does this right away with at most 500 contacts. When
someone adds or changes one contact, Vocator always looks for duplicates of that contact right away.

## Try form actions again

```bash
docker compose exec app vocator form:entry:retry
```

Vocator runs the [actions of a form](../use/forms.md#actions) right after someone sent it. This command tries again what
failed, or what was interrupted because the server stopped, for entries of the last 7 days. What went well does not
happen again.

It ends with exit code 1 when something still fails. The entry says why.

## Clean up form entries

```bash
docker compose exec app vocator form:entry:clean-up
```

It deletes for good:

- the entries that are older than the form [keeps them](../use/form-entries.md#how-long-entries-stay)
- suspected spam of more than 30 days ago
- [anonymous contacts](../use/form-entries.md#anonymous-contacts) without any entry left, unless they have a note, an owner or
  website visits

All other contacts stay as they are.

## Clean up visits

```bash
docker compose exec app vocator visit:clean-up
```

It deletes for good what is older than [the days that you chose](../use/website-tracking.md#how-long-visits-stay):

- anonymous contacts who came from a website, with all their visits, unless they have a form entry, a note or an owner
- visits of everyone else
- the devices of visits, and of clicks and opens in emails

The contacts with an email address or external ID stay, and so do the views per page.

## Clean up the bin

```bash
docker compose exec app vocator bin:clean-up
```

It deletes for good what is in the [bin](../use/bin.md) for more than 30 days, with everything that belongs to it. The
[activity log](../use/activity.md) then says how many of each kind. For deleted contact fields, [`cleanup:run`](#clean-up) does this.

## Warn about apps

```bash
docker compose exec app vocator api:app:notify
```

It sends an email 14 days and 1 day before the last day of an [app for the API](../use/apps.md#before-the-last-day), to
who made it. Run it once a day. It never sends the same warning twice.

## Read the mailbox for bounces

```bash
docker compose exec app vocator bounce:read
```

It reads every [mailbox for bounces](../use/email.md#with-smtp-a-mailbox-for-bounces) and finds out which emails came back.
Every 5 to 15 minutes is often enough. You only need it with SMTP. Without a mailbox, it does nothing.

It ends with exit code 1 when it cannot read a mailbox. The page of the mail service then says why.

## Check the domain

```bash
docker compose exec app vocator domain:check
```

It does the [domain check](../use/email.md#domain-check) of every sender again, without sending an email. When something is
wrong, the dashboard says so to everyone who may see the email settings. Once a day is enough.

It ends with exit code 0, also when the domain is not right, because that never stops an email.

## Clean up

```bash
docker compose exec app vocator cleanup:run
```

It deletes for good:

- sign-ins that ended
- entries of the [activity log](../use/activity.md#how-long-entries-stay) that are too old
- the values of [contact fields](../use/contact-fields.md) that someone deleted 30 days ago
- what Vocator remembers about a change of many contacts, a day after it ended. The timelines keep what changed
- the rows of old [imports](../use/import.md)
- the [requests of apps](../use/apps.md#see-what-an-app-does) of more than 7 days ago, and their old keys
- days in the graph of [scores](../use/scores.md) of more than two years ago. The points stay
- numbers of the [dashboard](../use/dashboard.md) that nobody looked at for a day
- tokens of [OAuth](../api/oauth.md) that ended
- what Vocator needs to count the first [open](../use/emails.md#opens) of an email, 90 days after it went out

## Plugins

```bash
docker compose exec app vocator plugin:add <npm package or URL>
docker compose exec app vocator plugin:list
docker compose exec app vocator plugin:remove <package name>
```

After adding one, [update the tables](#update-the-tables). Restart Vocator after adding or removing one. See [Add a plugin](../plugins/add.md).
