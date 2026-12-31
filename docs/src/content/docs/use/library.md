---
title: Library
description: Every picture and PDF for your emails, forms and landing pages in one place.
sidebar:
  order: 8
---

**Library**, under **Content** in the menu, has all pictures and PDFs. Everyone who may see emails, forms or landing pages sees
it. Whoever may edit one of those can upload files, change them and hide their address. To delete a file, someone needs **Delete** for
emails.

Search by name or address, or choose a **Kind**. Both are in the address of the page, so you can send someone a link. Choose the name of a
file to see it larger, with everything that uses it.

## Add a file

Choose **Upload**, and drop a file on the field or choose one. You can also add a picture while you work on an email, a form or a landing
page.

- **Pictures** are JPEG, PNG, GIF or WebP, up to 10 MB. Vocator [makes a new picture of each](emails.md#what-happens-to-a-file).
- **PDFs** are up to 20 MB. Vocator looks at what is really in the file, and refuses one with a script in it or that starts another
  program. It also refuses a PDF that it cannot look into, such as many with a password.

## The address of a file

A file gets an address with its name in it, such as `/media/summer-sale.jpg`. If another file has that address already, the new one gets a
number: `summer-sale-2.jpg`. So an upload never replaces something by accident. A name without letters from A to Z or digits, such as one in
Japanese, becomes `picture` or `file`.

**Copy address** in the menu with the three dots gives the full address. When you give the file another name with **Edit**, the address stays the same.

Pictures from before Vocator had a library keep their long random address, so emails that you sent keep working.

:::caution
Everyone who has the address of a file can open it, without signing in. Inboxes and visitors need that. Do not upload anything that
has to stay secret.
:::

## Link to a PDF

Where you add a link, such as in a button or a text, choose one under **PDF from the library**. The address is then filled in.
This works in emails and on landing pages.

## Hide the address

A name in an address is easy to guess. Choose **Hide address** in the menu with the three dots to give a file a long random address instead.
Search engines then also hear that they should not list the file.

This is not a lock: everybody who gets the link can open the file and pass it on.

Hiding changes the address, and the old one stops working right away. Vocator puts the new address in your drafts and in everything that is
published. It cannot do that in emails that people already got, so there the file is gone. Before you hide a file, Vocator shows where it is
used, and how many people got an email with it.

- An email with a link to the file gets a new version, with a note about it. Clicks on the old and the new link count together.
- Rules about a click on the old link stay as they are, and people who clicked it still fit them.
- If the file is in something that your role cannot change, you cannot hide it.

**Show address** gives the file an address with its name again. That also changes the address, in the same way.

## Delete a file

You can always delete a file. Vocator first shows where it is used, also in emails that you sent. If your role cannot see some of
those places, it only says how many there are.

The file goes in the [bin](bin.md#files) for 30 days. What still uses it says that at the block, and you can only publish a draft again
after you choose another file. The [dashboard](dashboard.md#the-parts) shows which published emails, forms, landing pages and live campaigns miss a
file. An inbox can keep its own copy of a picture for a long time.

## Replace a file

The address of a deleted file is free at once. When you upload another file with the same name and of the same type, it gets that address. It then
shows everywhere the old one did, also in emails that people already got.

1. Delete the old file.
2. Upload the new one with the same file name, such as `price-list.pdf`.

The type is the end of the address, so a PNG does not replace a JPEG. In emails that people already got, a picture keeps the width and
height of the old one, so choose one with the same shape.
