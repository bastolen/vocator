---
title: Activity
description: See who signed in and who changed what.
sidebar:
  order: 5
---

Administrators find it in **Settings**, under **Activity**. They can let a [role](roles.md) see it too.
The newest entries are at the top, and you can filter on a person, a kind of entry and a period.

![The page Activity, with filters and entries of today](../../../assets/activity-light.png)

## What is in it

- Signing in and out
- New, forgotten and changed passwords, but never the password itself
- Authenticator apps, codes by email, backup codes and passkeys, but never the codes
- Changes to users and roles, with the old and the new value
- Requests for another email address, and who approved, declined or withdrew them
- Changes to the list of [IP addresses](../install/ip-addresses.md), and to where Vocator reads the address of a visitor
- [Imports](import.md) of contacts, but only how many contacts and never who they were
- Contacts that were deleted, also by an [app](apps.md), but only how many and never who they were
- Contacts that were [exported](export.md), but only how many and not who they were
- Contacts that were put on [do not contact](contacts.md#do-not-contact) or taken off it, but not which ones
- Contacts that were merged, but not which ones
- Contact fields and their groups that were made, changed, moved or deleted
- Duplicate rules that were made, changed or deleted
- Segments that were made, changed, copied or deleted, but not who was added or removed by hand
- [Scores](scores.md) that were made, changed or deleted, but not the points of a contact
- [Campaigns](campaigns.md) that were made, copied, renamed, planned, put live, paused, continued, stopped or
  deleted, also when Vocator did it by itself, and runs that someone tried again, skipped a step of or ended. Not every
  change to a draft
- Emails that were made, copied, published, put back, tested, sent to a contact or deleted, but not every change to a
  draft, and not who got them
- [Links that were fixed](emails.md#fix-a-link) in sent emails and in synced patterns, with the old and the new
  address
- Patterns that were made, renamed, published or deleted
- Form entries that someone deleted, exported or marked as not spam, and changes to how long they stay
- Forms that were made, copied, renamed, published or deleted, or got another description, drafts that someone
  discarded, and own HTML that was turned on or off
- Landing pages that were made, copied, renamed, published, unpublished or deleted, or got another address, and drafts that
  someone discarded
- [Categories](categories.md) that were made, changed or deleted, and items that were added to or removed from them
- What someone restored from the [bin](bin.md) or deleted for good, and how many of each kind the command deleted after 30 days
- Themes that were added, replaced, deleted or chosen for everything new, and templates that were made or deleted
- Pictures and PDFs in the [library](library.md) that were added or deleted, got another name or alt text, or whose address was hidden
  or shown
- Changes to the [time zone](segments.md#time-zone), the [default country](duplicates.md#exact-or-fuzzy) and the
  [websites that may show forms](forms.md#allowed-websites)
- Changes to [website tracking](website-tracking.md), but not which IP addresses it leaves out
- Changes to the [address of landing pages](../install/domain.md#an-address-for-landing-pages) and to the code of the tag manager
- Changes to the [allowed hosts](campaigns.md#allowed-hosts)
- Changes to the [line to unsubscribe](emails.md#the-link-to-unsubscribe)
- [Apps for the API](apps.md) that were made, changed or deleted, or got a new key, but never the key
- Apps that someone connected to their account or disconnected
- Broadcasts that were started, planned, paused, continued or stopped
- Changes to the most emails per second and the [frequency limit](email.md#frequency-limit), and to how Vocator sends [email](email.md), but not to what
- [Test mode](email.md#test-mode) that was turned on or off, and changes to who can get email then
- Plugins that were added, updated or removed
- What [plugins](../plugins/activity.md) write down themselves

Other changes to a contact are in its [timeline](contacts.md#timeline-and-notes).

Each entry shows who did it and from which IP address, if that is known. Vocator only notices a change
of plugins when it starts, so that entry has the time of the restart and nobody's name.

## Wrong passwords

One or two wrong passwords are not in the list, because that is often a typo. After three in a row
within 15 minutes there is one entry. Its number goes up when it continues.

## How long entries stay

Entries of more than 31 days ago are not in the list any more. The command
[`cleanup:run`](../install/commands.md#clean-up) on the server deletes them for good. You can only change that with `ACTIVITY_DAYS` in the
[settings of the server](../install/settings.md), so nobody can use Vocator itself to remove their
traces.

Names, email addresses and IP addresses stay in the entries until then, also after someone is deleted.
