---
title: Landing pages
description: Make pages for your website, and publish them at an address of your own domain.
sidebar:
  order: 7
---

A landing page is a page on the web that you make yourself, for example to link to from an email. You find them under
**Content**, when your [role](roles.md) may see them. Pages that belong together can go in a [category](categories.md).

## Make a landing page

Choose **New landing page**. Only people who work in Vocator see the name. The address follows the name, and you can
write another one.

The editor works the same as the one for [emails](emails.md), with the same blocks and the same keys. These things are
different:

- **Background across the screen.** Select a group and switch on **Full-width background**. What is in the group stays in
  place.
- **Phone.** On a phone, columns go below each other.
- **Merge tags.** Someone who comes from an email sees their own details. See [Personal pages](#personal-pages).
- **Menu.** A block with links to other pages. An email cannot have one.
- **Form.** A block with one of your [forms](forms.md). An email cannot have one either.

A new page starts with the default [theme](themes.md). You can choose another one in the editor, under **Page**.

## Make a website of your pages

- **Link to a PDF.** Choose one under **PDF from the library**, after someone uploaded it in the [library](library.md).
- **Link to a page.** Where you add a link, choose one of your pages under **Landing page**. The address is then filled
  in. When you change the address of that page later, the link keeps working.
- **Menu.** Add the block **Menu** and give every link a text. With **Fold on a phone**, the links are behind a button
  on a small screen.
- **Header and footer.** Put them in a synced [pattern](patterns.md), and insert that on every page. When you
  publish a change of the pattern, all published pages with it change right away.
- **Home page.** Choose **Use as home page** in the menu with the three dots. Visitors then get that page at your bare
  domain, such as `example.com`. There is one home page. Without one, the bare domain goes to the sign-in page.

When someone opens an address without a page, they see **Page not found**, with the colors of your default theme and a
button to the home page.

### When a page does not work

When something is wrong with Vocator, such as a database that is away, visitors see **This page does not work right now**,
with a button to try again. It also has the colors of your default theme, and says nothing about Vocator or about what is
wrong. The same page shows for a form and for a link in an email.

### Search engines

Search engines find your published pages in `/sitemap.xml`. Pages with **Hide from search engines** are not in it.

## Add a form

1. Add the block **Form**, and choose one of your forms. Vocator says so when a form is not published yet, because
   visitors cannot get it then.
2. Publish the page.

The page always has the published version of the form. When you publish a change of the form, visitors get it right away,
and you do not have to publish the page again.

The form keeps the look that you chose under [Look on a website](forms.md#the-look). With **Look of
the website**, it takes the fonts and colors of your page.

Each [entry](form-entries.md) shows which page it came from. Visitors without JavaScript get the form in a frame, and can send
it too. When you delete a form, Vocator shows the pages that have it.

## Personal pages

A page can have [merge tags](emails.md#merge-tags), such as `{{contact:first_name|there}}`. Someone who opens the page
from an email that you sent with Vocator sees their own details. Everyone else sees the words after the `|`. So one page
works for both, and you always want to write those words.

You do not have to do anything for the link. Add a normal link to the page in your email. When the email goes out,
Vocator puts a long random code behind the address, made for that one email. It only does so for pages with merge tags.

- **Forwarded emails.** Whoever gets the link sees the same details. That is why you cannot use
  [sensitive fields](contact-fields.md) on a page. When you make a field sensitive later, pages stop showing it right away.
- **After 90 days**, the link still opens the page, but with the words for everyone.
- **Changes.** The page shows the details as they are now, not as they were when you sent the email.
- **Search engines and browsers** are asked not to keep a personal page.
- **Links** can go to [another website for each contact](emails.md#a-website-for-each-contact).
- **Forms** on the page stay empty.
- **Test emails** have no code, because nobody got them. Use the [preview](#preview) to see the page as a contact.

## Address

The address comes right after your domain, such as `example.com/pottery`. It can have small letters, numbers and
hyphens. With a slash you put a page below another name, such as `courses/pottery`.

Every address can be used once. Vocator needs some addresses itself, such as `auth`, `api` and `media`, and says so when
you choose one of those.

Landing pages can also have [a domain of their own](website-tracking.md#a-tag-manager-on-landing-pages).

You can change the address later with **Change address**. That happens right away, also when the page is published. The
old address redirects to the new one, until another page takes it.

## Details

The tab **Details** comes first. At the top it shows the [views](#views) of the page. Below them are the settings:

| Setting                      | What it does                                                                                                                                       |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Title**                    | Shows in the browser tab and in search engines. You need one to publish                                                                            |
| **Address**                  | Where people find the page                                                                                                                         |
| **Language**                 | The language of the text. Screen readers and search engines use it. A new page starts with your own language                                       |
| **Description**              | One or two sentences that search engines and social media can show                                                                                 |
| **Picture for sharing**      | Social media show it with a link to the page. 1200 × 630 pixels fits well                                                                          |
| **Hide from search engines** | Asks search engines not to show the page. Everyone with the address can still open it                                                              |
| **Load the tracking script** | Puts the script of [website tracking](website-tracking.md#landing-pages) on the page while that is on                                              |
| **Load the tag manager**     | Puts the [tag manager](website-tracking.md#a-tag-manager-on-landing-pages) of the settings on the page. Only there when an administrator added one |

## Preview

Open the tab **Preview** to see the draft as visitors would get it. Choose **Computer** or **Phone** for its width.
You can try a form there. Vocator does not save what you send.

With **Shown to**, choose **A contact who comes from an email** and then a contact, to see the page with their details. You
need permission to see contacts for this.

## Draft and publish

Everything you change is saved in the draft. Visitors get the published version, so nothing changes for them until you
choose **Publish**. When something is not finished, such as a button without a link, Vocator says what it is and
brings you there.

With **Discard changes**, the draft is the same as the published version again. Vocator keeps the draft and the published
version, and no older ones.

**Unpublish** in the menu with the three dots takes the page offline. You keep the draft, and can publish it again.

:::note
Everyone on the internet can open a published page, also when you limit Vocator to certain
[IP addresses](../install/ip-addresses.md). That limit is only for the people who work in Vocator.
:::

## Views

The tab **Details** shows how often someone opened the page on each day, for the last 7, 30 or 90 days. The list of landing
pages shows the views of the last 30 days, and you can sort by them.

Vocator only keeps a number for every day. It does not use cookies, and does not keep who opened the page. So these are
views, and not people:

- Someone who opens the page three times counts three times. You and your colleagues count too, unless
  [website tracking](website-tracking.md#what-counts) is on.
- Search engines and other programs that say what they are do not count. The preview does not count either.
- A day starts at midnight in the [time zone](segments.md#time-zone) of Vocator.

**Visitors who agreed** is about people. It says how many visitors in that period agreed that Vocator
[follows them](website-tracking.md#follow-visitors), and each of them counts once. It stays at zero while website tracking
is off.

A copy of a page starts at zero. When you restore a page from the [bin](bin.md), its views are there again.

## Duplicate, rename or delete a page

Open the menu with the three dots. A copy starts as a draft with an address of its own. When you delete a page, it goes
offline right away. For 30 days you can restore it from the [bin](bin.md#landing-pages), with its address and its views.
