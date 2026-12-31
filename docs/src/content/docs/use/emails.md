---
title: Emails
description: Write an email, publish it, send it to one contact or to segments, and see what came of it.
sidebar:
  order: 6
---

You find your emails in the menu, under **Content** and then **Emails**. What you can do there depends on your
[role](roles.md). You can send an email [to one contact](#send-it-to-a-contact) or [to segments](#send-it-to-segments), let a
[campaign](campaigns.md) send it, or copy the finished HTML and use it somewhere else. Emails that belong together can go in a
[category](categories.md).

## Write an email

1. Choose **New email** and give it a name. Only people who work in your Vocator see the name. Choose the
   [kind](#marketing-or-service), which you cannot change later. When you have
   [themes](themes.md), choose one. It starts with the theme for new emails. When there are
   [templates](#templates), choose what to start with.
2. Under **Details**, write the subject and the preview text. The inbox shows the preview text after the
   subject. **In the inbox** shows how that looks on a computer and on a phone, while you write.
3. Under **Editor**, add blocks: a heading, a text, a list, a quote, a button, a table, details,
   preformatted text, social icons, columns, a group, a divider, a spacer, or one of the
   [blocks with pictures](#pictures). Or insert a [pattern](patterns.md) that you made before. Choose one at the side, or drag it to its place. **Search** finds blocks and patterns by their name.

![The editor, with the blocks on the left and the settings on the right](../../../assets/editor-light.png)

Click a block to change it. The toolbar above the email then has what you can do with it: move, duplicate or
delete it, [format text](#format-text), or add a link. **Turn into** makes a text, a heading, a list or a quote
of what you wrote. The other settings of the block are on the right. On a small screen, **Settings** in the toolbar
opens them.

A heading has a level from H1 to H6. Use H1 for the title of the email and the next levels for what is below
it, so people with a screen reader can find their way.

A button and a link need a full address: a page (`https://`), an email address (`mailto:`) or a phone
number (`tel:`).

## Templates

A template is an email that others can start from, with the blocks, pictures and text already in place.
**New email** shows them with a small preview: the ones of the [theme](themes.md) that you chose, and the ones that
people saved from an email with that theme. Choose **Empty** to start with nothing.

The new email gets everything that is in the template, also its theme. After that, the two have nothing to
do with each other: a change to one never reaches the other.

To make a template of an email, open the menu with the three dots and choose **Save as template**. It gets the
draft as you see it. Two saved templates cannot have the same name. To change a template, make an email from
it, save that as a new template and delete the old one.

An email in MJML can be a template too. The new email then starts in MJML.

The bin on a template deletes it, and you can restore it from the [bin](bin.md) for 30 days. You can delete the ones you saved, and
all of them when your role may manage themes. A template of a theme goes away with that theme.

If someone deleted a picture or the theme of a template, the new email still opens. The block says that its
picture was deleted, and the settings of the email say it about the theme. The email keeps the look of a
deleted theme until you choose another one. Its templates are in the list of every theme.

## Format text

Select words in a text, a list, a quote, a table or the text of **Details**, and choose what you want in the
toolbar or press the keys. Without a selection, it is for what you type next.

| Button            | Keys                                  |
| ----------------- | ------------------------------------- |
| **Bold**          | Ctrl+B, or Cmd+B on a Mac             |
| **Italic**        | Ctrl+I, or Cmd+I on a Mac             |
| **Underline**     | Ctrl+U, or Cmd+U on a Mac             |
| **Strikethrough** | Ctrl+Shift+S, or Cmd+Shift+S on a Mac |
| **Text color**    | None                                  |
| **Link**          | Ctrl+K, or Cmd+K on a Mac             |

People expect a link where words have a line under them, so use **Underline** only when nothing else fits.

With **Text color** you choose a color of the theme, or any other below it. A color of the theme changes along
when the email gets another theme. For a color of your own, Vocator asks what to do with it then. It also says
when the words are hard to read on their background. **Remove color** gives the words the color of the block
again. For all the text in a block, or for a heading, use **Text color** in the settings on the right.

The plain text of an email has no formatting. So do not let a color or a line through a word be the only thing
that says something, such as an old price.

## Lists

Add a **List**, or type `- ` or `1. ` at the start of a text. In the toolbar or the settings you choose bullets or
numbers.
A list with numbers can start at another number, and can count down with **Reverse order**.

| Key       | What it does                                                             |
| --------- | ------------------------------------------------------------------------ |
| Enter     | Adds an item. On an empty item, it goes back a level or leaves the list. |
| Tab       | Indents the item                                                         |
| Shift+Tab | Outdents the item                                                        |
| Escape    | Leaves the text, so Tab goes to the next part of the page again          |

The buttons **Indent** and **Outdent** in the toolbar do the same as Tab and Shift+Tab.

## Quotes

Add a **Quote** for something that someone said. Write their name under **Name** in the settings, and it
comes below the quote. Press Enter twice at the end to go on with a normal text.

A **Pull quote** is large and in the middle, to draw attention to one sentence. In the settings you can change
a quote into a pull quote and back.

## Tables

Add a **Table** for data such as prices or times. To put things next to each other, use
[columns](#columns) instead.

Click a cell to write in it. The toolbar then has a menu for its row and one for its column. There you
insert, move and delete them. In the settings you choose:

- **Header row** and **Header column**: the first row or column says what the others are. A screen reader
  says it with every cell.
- **Striped rows**: every other row has a light background.
- **Caption**: a line above the table that says what it is about.
- **Text align** of the column that you are in. For numbers, right is the easiest to read.

| Key         | What it does                                           |
| ----------- | ------------------------------------------------------ |
| Tab         | Goes to the next cell. In the last cell, it adds a row |
| Shift+Tab   | Goes to the previous cell                              |
| Up and down | Go to the cell above or below                          |
| Enter       | Starts a new line in the cell                          |
| Escape      | Leaves the table                                       |

Copy cells in a spreadsheet and paste them in a cell. They fill the table from there, and it grows when it
has to. A table has at most 100 rows and 10 columns.

On a phone a table stays a table, and long texts go on on the next line. Words do not break, so with more
than four columns the table can be wider than the screen. People then have to scroll sideways.

## Preformatted text

**Preformatted** has letters that are all as wide, and keeps every space and every line as you typed it.
Use it for code, or for text that you lined up with spaces. A line that is too long for a phone goes on on
the next one. A tab becomes four spaces.

## Details

**Details** has a summary, and a text that folds when someone clicks the summary. In the settings you
choose whether it is open at the start.

:::note
Only some email programs, such as Apple Mail, can fold the text. In all others, such as Gmail and Outlook,
people always see all of it. So never write something like “click here to read more”.
:::

## Social icons

**Social icons** is a row of links to social networks, your website or your email address. Choose **Add a
network** and write the address of your page there. The name is what a screen reader says and what people
see when their inbox does not show pictures. Vocator fills in the name of the network. You can change it, or
leave it empty. You can also show the names next to the icons.

You choose the size of the icons, the space between them and where they stand. They have the main color of the
theme. The icons come from your own Vocator, so no other website sees who opens your email.

## The whole email

Choose **Email** at the top of the settings to change the background, the background of the content and the
width. Below the email you see where you are, for example **Email** > **Columns** > **Text**. Choose a part
of it to select that part.

## Colors, fonts and space

Below the settings of a block you choose how it looks. The options are in groups, such as **Color**,
**Typography**, **Spacing** and **Border**. You see the ones that people use most. The button with three dots next to a group has the
other ones, and **Reset** to go back. What is rare is under **Advanced**.

What you do not choose comes from what is around the block: first its column, then its row and its cover or group, then
the email, and at last the theme. A hint tells where a value comes from, such as **From the group**. So for one
font in the whole email, choose it once in the settings of the email.

- **Colors** come from the theme, or you pick your own. Vocator warns you when text is hard to read on its
  background.
- **Full width** makes a button as wide as the email. A divider has a color, a thickness, a style and a width too.
- For columns, choose the space between them and whether they align at the top, the middle or the bottom. Click a column to give it its own
  background.

### Theme

Choose a [theme](themes.md) in the settings of the email. All colors that come from the theme change with it. When you
picked colors yourself, Vocator asks for each one if you want to keep it or use a color of the new theme.

### Custom CSS

Under **Advanced** you can give a block, a group or the whole email **CSS classes** and **Custom CSS**. It is for that
part and what is in it. `&` is the block itself:

```css
& {
  letter-spacing: 1px;
}
& a {
  color: #0b5d4d;
}
```

Vocator tells you when something is wrong or does not work in an email. Until you correct it, the email keeps
the CSS that worked. Many mail programs leave out a part of the CSS, so send yourself a test. The editor does not
show rules of a theme for all elements of one kind, such as `h1 { }`. The preview does.

## Details of an email

**Details** has everything about an email that is not in the email itself.

- **Name:** choose the pencil next to the title to change it.
- **In the inbox:** shows the sender, the subject and the preview text. With **Shown with** you see the merge tags,
  the details of a contact, those of a made-up person, or what someone gets of whom you know nothing.
- **Sender:** who the email comes from, and the mail service that sends it. With more than one
  [sender](email.md#senders), choose one here, or leave it at the default for this kind of email. The choice counts after
  you publish. An administrator adds senders under [Email](email.md).
- **Reply-to address:** when someone answers the email, the answer goes to the address of the sender. For another
  address, write it here.
- **Extra data:** what [an app sends along](#extra-data) with this email.
- **Advanced:** how [opens and clicks](#results) count for this email.

After you sent the email, the page starts with its [results](#results).

## Marketing or service

Every email is one of two kinds. You see it below the name of the email.

|                                                         | Marketing email | Service email                                |
| ------------------------------------------------------- | --------------- | -------------------------------------------- |
| For                                                     | News and offers | Something that someone did, such as an order |
| Link to unsubscribe                                     | Always          | Only when you add it                         |
| Someone who unsubscribed                                | Does not get it | Gets it                                      |
| Someone on [do not contact](contacts.md#do-not-contact) | Does not get it | Does not get it                              |

Choose the kind when you make an email. You cannot change it later, but a copy can have another kind. Emails from
before Vocator had the two kinds are marketing emails.

Vocator checks this right before it sends. When someone does not get an email, their timeline says why.

### The link to unsubscribe

Put `{{email:unsubscribe_link}}` in the text, in the address of a button or link, or in your own code, also in a
[theme](themes.md) or [pattern](patterns.md). When a marketing email does not have it, Vocator adds a short line with
the link at the bottom. The preview shows that line.

An administrator can change the line under **Settings**, **Email**, on the tab **Defaults**. There is one line for all
emails. The link is a merge tag that can be anywhere in the text, and the words after the `|` are what people click:

```text
Had enough of our news? {{email:unsubscribe_link|Unsubscribe here}}, and we stop right away.
```

A line without the link cannot be saved. Leave it empty for the line of Vocator, which is in Dutch when the default
country is the Netherlands or Belgium, and in English otherwise.

The link opens a page that asks people to confirm with one click, because security scanners open every link in an
email. After that they can say why, or subscribe again. The page has the look of the theme for everything new.

Marketing emails also tell the inbox how to unsubscribe, so many inboxes show their own button for it. For
that button, Vocator needs an address with `https://`.

## UTM tags

UTM tags are words behind a link, so the statistics of a website show where a visitor came from. They are under
**Details**, and Vocator puts them behind every web link in the email. A new email has the first three already:

| Field    | Tag            | In a new email                                                     |
| -------- | -------------- | ------------------------------------------------------------------ |
| Source   | `utm_source`   | `newsletter`                                                       |
| Medium   | `utm_medium`   | `email`                                                            |
| Campaign | `utm_campaign` | The name of the email, so `spring-sale` for an email “Spring sale” |
| Term     | `utm_term`     | Nothing. Choose **Add term or content** to use it                  |
| Content  | `utm_content`  | Nothing. Choose **Add term or content** to use it                  |

The campaign changes with the name of the email, until you write your own. **Follow the name** goes back. A template keeps
its own source and medium, and a copy keeps all tags, with a campaign for its new name.

Below the fields you see what a link of the email becomes. An empty field adds nothing. A link that already has a tag
keeps its own. [Website tracking](website-tracking.md) shows the campaign and the source with a visit, and other programs for
statistics on your website can read the tags too.

## Columns

Drag a block against the left or right side of another block to put them next to each other. Or add
**Columns** and fill them. A row has two to four columns.

Drag the edge between two columns to change how wide they are, or choose the widths in the settings of the row.
On a phone the columns are under each other.

## Groups

A group is a box around several blocks, so that a part of the email stands out. A new group has a thin
border. There are two ways to make one:

- Add a **Group** and fill it. An empty group has a button to add the first block.
- Select a block and choose **Put in a group** under **Move** in the toolbar. Then drag other blocks into it.

A group can hold every block, also columns, but not another group. Drag the group to move everything in it
together. **Duplicate** copies the group with what is in it, and **Delete** deletes both. To keep the
blocks, choose **Ungroup** under **Move**.

You cannot publish an email with an empty group. In the preview and in a test, an empty group is left out.

## Space between blocks

A **Spacer** is empty space, from 4 to 200 pixels high. Drag its bottom edge, or type the height in the
settings. People with a screen reader do not notice it.

## Pictures

Four blocks have a picture in them. Choose **Choose a picture** in the block, or drop a file on the field in
its settings.

You can also paste a picture in the email, or drop one or more files on it from your computer. Each picture
gets an **Image** block. While you drag, a line shows where they land. Drop a file on an image block without a
picture to put it in that block. A pasted picture comes after the block that you are in, or in the place of
an empty paragraph.

The block shows how far the upload is, and you can go on with the email. Stay in the editor until the
pictures are there. Vocator says it when a file does not fit, and does not add that one.

| Block       | What it is                                                                  |
| ----------- | --------------------------------------------------------------------------- |
| **Image**   | One picture                                                                 |
| **Gallery** | Two, three or four pictures next to each other, in as many rows as you need |
| **Cover**   | A picture with other blocks on it, such as a title, a button or columns     |
| **Video**   | A picture with a play button, which opens a video                           |

### Alt text

Write in **Alt text** what someone misses who cannot see the picture. When the picture has a link, say where
the link goes. The alt text is optional: without one, the picture gets an empty `alt`. A screen reader then
skips the picture, or reads the address when it has a link.

### Image

An image is as wide as the picture itself, but never wider than the email or its column. Give it another
**Width**, or turn on **Full width**. On a phone, a picture that does not fit gets smaller.

With **Link**, the picture opens a page when someone clicks it.

### Gallery

Click a picture in the gallery to change its alt text or link. The plus in the toolbar adds another one. A
gallery has at most 50 pictures.

To change the order, drag a picture with the mouse. You can also choose a picture and use **Move earlier**
and **Move later** in the settings, or press Alt with an arrow key.

A phone shows as many pictures next to each other as a computer, only smaller. This works in every email
program, and the email does not become very long. Four next to each other are small on a phone, so choose
two when people have to see details.

### Cover

A cover is a picture with blocks on it. A new one starts with a heading. Add what you like to it, such as a
text, a button, a table or columns, or delete the heading. It can hold every block, except a group, a synced
pattern and another cover.

- Press Enter in the heading to go on with a text, or drag blocks into the cover.
- With the keyboard, choose **Move into the cover** under **Move** in the toolbar of a block that is right
  above or below it. **Move out of the cover** does the opposite.

What is on the cover takes its text color, font and text align, unless you choose something else for a block.
A button has the two colors of the cover the other way around.

To keep the text readable, there is a color between the blocks and the picture:

- **Overlay color** is over the picture, and also behind it. Outlook on Windows does not show a picture
  behind text, so people see only this color there. The same goes for people who do not load pictures.
- **Overlay opacity** says how much of the picture the color hides. At 0% you see only the picture, and at
  100% only the color.

Vocator warns when the contrast between the text and the overlay color is less than 4.5 to 1. It cannot
judge the picture itself, so look at the preview too.

The picture of a cover has no alt text, because it is only a background. Write everything that matters in the
blocks on it. You can only publish a cover with a picture and at least one block.

### Video

An email cannot play a video. So people see a picture with a play button, and that opens the address in
**Video URL**. Choose the **Thumbnail** yourself: Vocator never loads anything from the website of the
video. Vocator draws the play button in the picture, so people see it in every inbox that shows pictures.

The alt text starts as “Watch the video”, with the alt text of the picture behind it. Someone who does not
load pictures reads this and can still open the video. You can change it, or leave it empty.

### What happens to a file

Vocator takes JPEG, PNG, GIF and WebP files of at most 10 MB and 50 million pixels. For an animation, all
its frames count together. You can also choose a picture that is there already.

Vocator makes a new picture of each file:

- What was hidden in it is gone, such as where a photo was taken.
- A picture that is wider than 1800 pixels becomes 1800 pixels wide.
- WebP becomes JPEG, or PNG when it is partly transparent, because many inboxes do not show WebP.
- An animated GIF keeps moving. An animated WebP becomes a GIF, and an animated PNG stands still. In a
  video block, only the first frame of an animation shows.

:::caution
Inboxes have to load your pictures, so anyone who has the address of a picture can open it, without
signing in. The address is too long to guess. Do not upload anything that has to stay secret.

The address starts with the [address of your Vocator](../install/settings.md). Pictures in emails that you
sent before stop working when you change it.
:::

### Delete a picture

You cannot delete a picture that is in a published version or in a synced [pattern](patterns.md). Vocator
shows where it is. That also counts for what is in the [bin](bin.md), because someone can restore it.

Before you delete another picture, Vocator shows which drafts, templates and patterns have it. A draft then says at
the block that its picture was deleted, and you can only publish it after you choose another one. The same
goes for a new email that starts from such a template. Emails that you sent or copied to somewhere else
cannot show a deleted picture any more, although an inbox can keep its own copy for a long time.

## With the keyboard

| Keys                                       | What they do                                                                                                                   |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| Up and down                                | Go to another block                                                                                                            |
| Tab                                        | Go to the next block, also from a text. With Shift, go back                                                                    |
| Enter                                      | Write in the block, or go to what is in it. Escape goes back to the block                                                      |
| Alt+F10                                    | Go to the toolbar. The arrow keys go through its buttons. **Settings** goes to the settings of the block, and Escape goes back |
| Alt with up or down                        | Move the block                                                                                                                 |
| Alt with left or right                     | Move the block to another column                                                                                               |
| Up and down on the bottom edge of a spacer | Make it lower or higher. With Shift, 10 pixels at a time                                                                       |
| Enter on a gallery                         | Go to its pictures. The arrow keys go to another one, with Alt they move it, and Delete takes it out                           |
| Shift with up or down                      | Select several blocks, to create a [pattern](patterns.md) or delete them. Escape stops it                                      |
| Delete                                     | Delete the block                                                                                                               |
| Ctrl+/, or Cmd+/ on a Mac                  | Go to the search for blocks and patterns. Escape goes back                                                                     |
| Ctrl+Z, or Cmd+Z on a Mac                  | Undo. With Shift, do it again                                                                                                  |

On a Mac, Alt is the Option key. On most Mac keyboards you also hold Fn for F10.

In a list and a table, Tab does something else while you write. Press Escape first to go on to the next block.

### While you write

| Keys                                  | What they do                                                                                                                                                                    |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/` in an empty paragraph             | Opens a list of blocks and patterns, which gets shorter as you type. Enter adds one, and Escape keeps what you typed                                                            |
| Enter in a heading                    | Starts a text below it. What is after the cursor goes along                                                                                                                     |
| Shift+Enter                           | Starts a new line in the same heading or paragraph                                                                                                                              |
| Backspace or Delete in an empty block | Deletes the block. Backspace goes to the end of the text before it, Delete to the start of the text after it. Also with the keys for a word or a line, such as Option+Backspace |

**Move** in the toolbar also moves a block into the group or the cover above or below it, and out of a group, a cover or columns.

## Merge tags

Type `{{` in a text, the subject or the preview text to put something about the person there, such as a first name or a
[contact field](contact-fields.md) that you made. The list gets shorter as you type, **Enter** takes the one that is marked, and **Escape** closes the list. The button
**Add a merge tag** does the same. Each person gets their own.

The part before the `:` is where it comes from. `contact` is for everything about a contact, and a
[plugin](../plugins/email-blocks.md#merge-tags) can add more, such as an event. `entry` is for the
[answers of a form](#answers-of-a-form). In an email that you open from a [campaign](campaigns.md#email), `entry` is for
the answers of its form, and `segment` for the segment that starts it. With more than one, the list has a heading for
each. If you type a tag without that part, such as `{{first_name}}`, Vocator adds it, unless two sources
have that name.

### The label or the value of a choice

A field with one or more choices is in the list twice. `{{contact:country}}` shows the label, such as Netherlands.
`{{contact:country.value}}` shows the value, such as NL, which is useful in a link.

### The Vocator ID

`{{contact:vocatorId}}` is the Vocator ID of the contact. Use it in a link to a page with a form, such as
`https://example.com/form?contact={{contact:vocatorId}}`, so the form [knows who it is](forms.md#send-the-vocator-id-along).

Whoever gets that link can change the contact with the form, also when the email was forwarded.

### Answers of a form

An email can have what someone answered in a [form](forms.md). Choose **Add a merge tag**, then **Answers of a form**, then
the form and the question. The tag has the name of the question, such as `{{entry:course}}`, so one email works for every
form with a question that has that name.

For a question with options, `{{entry:course}}` shows the label and `{{entry:course.value}}` the value. Whatever someone
typed is always plain text: HTML and merge tags in an answer do nothing.

Only an email that [a form sends](forms.md#email-the-person) has an entry. In every other email, these tags have the words
for [when they are empty](#when-it-is-empty). They have those too when the form does not
ask the question, or not any more. An email that you open from a [campaign](campaigns.md#email) shows the answers of
its form first.

### Extra data

An app can send an email [through the API](../api/emails.md), with details that Vocator does not know, such as an order number. Say
first what the app sends:

1. Open **Details** and choose **Add extra data**.
2. Fill in a name, such as `order_number`, and an example.
3. In the text, choose it under **Add a merge tag**. The tag is `{{data:order_number}}`.

A preview with the made-up person and a test show the example. In an email that does not come from an app, the tag has the words for
[when it is empty](#when-it-is-empty).

After you change a name here, change it in the text and in the app too. The app can use the new name once you publish.

### Sensitive fields

You can use a [sensitive field](contact-fields.md#required-unique-searchable-and-sensitive) in an email. The
contact gets the real value. A colleague without **See sensitive fields** sees •••• in its place, in the
**Preview** for a contact and in an email that was sent. A test has an example.

### When it is empty

You do not always know someone's name. After the `|` you write what to use then: `{{contact:first_name|there}}`. Someone without a
name then reads “Hi there”. When you choose a field, the cursor is already at that place. Type the words, or leave it
empty, and press **Enter**, **Tab** or `}}` to go on after it. If the text has the same field already, its words are filled in.

A merge tag is normal text, so you can change it at any time: click in it and type. When it is not a merge tag
any more, such as `{{contact:frist_name}}`, it gets a wavy line, and you have to correct it before you can publish.
A field of a form or a plugin that is not there does not stop you. It is empty then, so people read
the words after the `|`.

### In a link

A merge tag also works in the address of a link, a button, a picture or an icon, such as
`https://example.com/?name={{contact:first_name|friend}}`. It can never be a part of the domain, and it does not work in
`mailto:` and `tel:`. Vocator encodes what it fills in, so a space or `&` in a name does not break the address. UTM
tags come after it as usual. In the **Preview** you see the address filled in.

### A website for each contact

Do your contacts each have their own website, such as a page with their order? Start the link with the merge tag of the
field that has the address:

```text
{{contact:target_site|https://example.com}}
{{contact:target_site|https://example.com}}/offer?name={{contact:first_name|there}}
```

The address after the `|` is the default one, and you cannot publish the email without it. Vocator checks what each
person has in the field:

| In the field                                                                              | Where the link goes       |
| ----------------------------------------------------------------------------------------- | ------------------------- |
| `https://shop.example/nl`                                                                 | `https://shop.example/nl` |
| `shop.example`                                                                            | `https://shop.example`    |
| Nothing, or something that is not a web address, such as “none”                           | The default address       |
| An address that is not safe, such as one with `javascript:` or with a name and a password | The default address       |

- **What comes after it** starts with `/`, `?` or `#`. Vocator puts it behind the address of the person, and behind the
  default one: `https://shop.example/nl` and `/offer` become `https://shop.example/nl/offer`.
- **Every merge tag works**, also of [extra data](#extra-data), the answers of a form and plugins.
- **The address stays** as it was when the email went out, also when the field changes later.
- **Forms.** When a published form can fill in the field, anyone can choose where the link goes. Vocator then
  [warns you](#publish-a-version) before you publish.
- **On a landing page** it works too. Visitors who do not come from an email go to the default address.

## Edit code

**Edit code** turns the email into [MJML](https://documentation.mjml.io), a language for emails that
work in every inbox. You then write the code yourself, and Vocator says on which line something is
wrong. A merge tag is `{{contact:first_name|there}}`, with the word for when it is empty. In code you always
write the part before the `:` too. The same rules count for a merge tag [in a link](#in-a-link). Vocator does not read other files, so `mj-include` does nothing.

A cover becomes `<mj-cover>`, which is not in MJML itself. It goes in an `<mj-column>` and has one or more
`<mj-section>` in it, for what is on the picture.

**Back to blocks** brings the email back as it was before the code. What you changed in the code is then
lost, because code cannot become blocks. To keep it, publish a version first.

A synced [pattern](patterns.md) becomes normal code. A later change of the pattern does not reach it.

## The draft saves by itself

You always write in the draft. Next to the name of the email you see whether it is saved.

- **No connection**: Vocator keeps trying. Leave the page open until the draft is saved.
- **Someone else changed the same draft**: Vocator shows who it was, and asks which one you want to
  keep. The other changes are then lost, so talk to each other first.

## Publish a version

**Publish** turns the draft into the next version. You can write down what is new in it. If something is
missing, such as a subject, Vocator shows what to change first.

Before it publishes, Vocator warns you about:

- **A merge tag without a default text.** Whoever has nothing filled in there gets an empty space. Write
  [what to use then](#when-it-is-empty) after the `|`. The email address and the links that Vocator makes are always there.
- **A link that anyone can change.** A form can fill in the field that says [to which website](#a-website-for-each-contact)
  the link goes. The warning names the forms.
- **An email that is too large for Gmail.** Gmail cuts off the end above about 102 KB, often with the unsubscribe link in
  it. Vocator warns from 100 KB. Only the text, the links and the design count, and pictures do not. Delete some blocks to make it smaller.

A plugin can add warnings too. Each warning has a link to the place in the email. With **Go back** nothing is published,
and with **Publish anyway** the email is published as it is. The warnings do not come back when you send it.

What you change in the draft never changes a version. It keeps its number, its date and the name of who published it, also after that
person is deleted. Only a synced [pattern](patterns.md) in it can change, when someone publishes that pattern. You go on in the draft, and publish again when it is ready.

Under **Versions** you can:

- **Open** a version to see it.
- **Compare** two versions next to each other, or a version with the draft.
- **Put back as the draft**: the draft becomes the same as that version. What you changed in the draft
  since the last version is lost. All versions stay.

## Look at it first

**Preview** shows the draft or a version, as wide as on a computer or a phone. It starts with the merge tags
themselves. Under **Filled in for** you choose who to fill in: a contact that you search for, a made-up person, or
someone you know nothing about. Links do not open in the preview.

**Copy the HTML** copies the whole email. Each merge tag then has the words for when it is empty.

## Send yourself a test

Choose **Send a test**. Your own address is already there, and you can type another. The subject starts
with “[Test]”, and the merge tags are filled in for the made-up person.

When the email has answers of a form, you can choose a form and then an entry under **Answers of a form**. The test then has
the real answers. Everything about the contact is still from the made-up person. For this you need to see
entries, and answers that you may not see are ••••.

You can send 20 tests in an hour. It only works when Vocator has a
[mail server](../install/settings.md).

## Send it to a contact

Open the [contact](contacts.md) and choose **Send email**. Choose an email, look at what this person gets, and choose
**Send now**. You need the permission **Send to one person** for emails.

- Only emails with a published version are in the list. The contact gets the newest version at the moment of sending.
- When the mail service does not take it for now, Vocator tries again for a day, with longer pauses each time. For
  this, the command [`email:send`](../install/commands.md#send-emails-that-wait) has to run on the server.
- When it is not clear whether an email was sent, such as when the mail service did not answer, Vocator does not send
  it again by itself. So nobody gets it twice.

The [timeline](contacts.md#timeline-and-notes) of the contact says how it went and which version it was. **View email**
there shows what this person got, also after you change or delete the email.

### A link to the email in the browser

Some inboxes do not show an email well. Put `{{email:view_online_link}}` in the text, in the address of a button or
link, or in your own code. It becomes the address of a page with exactly the email that this person got.

Anyone with that address can see the email, so it is long and nobody can guess it. Search engines leave the page out.
After you delete the contact, the page is gone. In a preview and a test, the link opens an example.

## Send it to segments

The tab **Send** of an email sends it to everyone in one or more [segments](segments.md). One such send is a
**broadcast**. You need the permission **Send broadcasts** for emails, and to see segments and contacts.

1. [Publish](#publish-a-version) the email.
2. Choose the segments, and the segments to leave out. Below each one is when it was last updated.
3. Choose **Now** or **Later**. A later moment is in the time zone of your device.
4. Look at how many people get it, and choose **Send** or **Plan**.

The numbers also say why others do not get it: they are in a segment that you leave out, have no email address,
unsubscribed, are on do not contact, already got this email, or got enough marketing emails for the
[frequency limit](email.md#frequency-limit). When counting takes longer than a second, Vocator shows
an estimate, such as “About 240,000 people get it”.

- It goes to who is in the segments when the broadcast starts. Someone who comes in later does not get it.
- Someone in more of the segments gets one email. Two contacts with the same address each get their own.
- Right before each email goes out, Vocator looks again whether this person unsubscribed, is on do not contact, or
  reached the [frequency limit](email.md#frequency-limit) through another broadcast.
- Everyone gets the version that is the newest when their email goes out. The timeline says which one that was.
- To send an email again, make another broadcast. People who already got it are left out, unless you tick **Also send to
  people who already got this email**.

### In the background or in your browser

With **In the background**, the server sends the emails, and you can close the page. For this, the command
[`email:send`](../install/commands.md#send-emails-that-wait) has to run on a schedule. A planned broadcast always goes in
the background.

Without it, the page itself sends them. Keep it open until everything is sent. When you close it or go to another page,
the broadcast pauses, and you can continue it later.

### Pause, continue or stop

You see how many emails are sent while a broadcast runs. **Pause** stops it for now, and **Continue** goes on with who
did not get it yet, in the background or in your browser. **Stop** ends it for good. What went out cannot be taken back.

Vocator pauses a broadcast by itself when the page that sends it is closed, when the mail service refuses every email,
such as with a wrong key, when [too many emails come back](#the-automatic-pause), and when who planned it may not send
emails any more. The [dashboard](dashboard.md) shows a
paused broadcast. When the mail service takes no more for now, the broadcast goes on by itself later.

An email or segment cannot be deleted while a broadcast still needs it.

### The automatic pause

After the first 500 emails, Vocator pauses a broadcast when 5% of them did not arrive, or when 0.3% were marked as
spam. Mail services close the account of senders who go over such numbers. Emails that your mail service did not even
try, because the address failed before, do not count.

Who started the broadcast gets an email. For one that [an app](../api/emails.md#send-a-broadcast) started, that is
whoever made the app. Look at who is in the segments first. After that, you can still choose
**Continue**. Vocator then shows the numbers and the risk, and does not pause this broadcast for them again. The
[activity log](activity.md) says who continued it.

This needs a mail service that [tells Vocator](email.md#bounces-and-spam-reports) what came back.

## Results

Once an email went out, the tab **Results** says what people did with it, for everything together or for one broadcast:
how many people opened it, clicked and unsubscribed, which links they clicked, and who did. The graph has the first time
that each person opened or clicked, for each hour, day or week. The numbers above it are always of the whole time.

You also see how many emails bounced, so did not arrive, and how many were marked as spam. **Arrived** is only there
when your [mail service tells it](connect-mail-service.md), with the part of what was sent. It says that the server of the
inbox took the email, which can still be the spam folder. An email that arrived and came back later only counts as bounced.
Choose **Arrived** above the list of people to see who got it.

You need the permission **View** for emails. The list of people only has the contacts that your role lets you see.

### Clicks

A link to a website goes through your Vocator, which counts the click and sends the person on. **Links** has every
link in what was sent, also the ones that nobody clicked. A link that is in the email twice is one row. With a merge tag
in the address, the results show the tag and not what was filled in, also when everyone goes to
[their own website](#a-website-for-each-contact). The timeline of a contact then shows both the tag and the address that
opened. For a [sensitive field](contact-fields.md), only people who may see it see that address. The same link with another
[default](#when-it-is-empty) is a row of its own.

These do not count:

- the links to unsubscribe and to view the email in the browser
- links in a test or a preview
- clicks of someone who is signed in to this Vocator in the same browser
- clicks of programs that check links, such as virus scanners. Vocator recognizes them when they say what they are, or
  when they follow several links within seconds. The timeline and the results show them apart

Untick **Follow clicks** under **Advanced** in the [details](#details-of-an-email) to have links go straight to the
website.

### Fix a link

Did you send an email with a wrong link? Choose **Fix link** in its row under **Links**, and fill in the right address. It
works right away for everyone who clicks the link, also in emails that arrived weeks ago and in the rest of a broadcast
that is still being sent. A later version of the email keeps the fix where the same place still has the old address.

- **More than one place.** When the address is in the email more than once, choose where to fix it, such as a button or a
  picture. All places are ticked at the start. When you leave some out, the list gets two rows.
- **The new address** is a web page, or one of your own landing pages. It can have the merge tags that are in the email
  already. Vocator adds the [UTM tags](#utm-tags) as before. A link that starts with a merge tag can get another default
  address in the same way.
- **The numbers.** The row then shows how many people clicked the new and the old address, and the total. Someone who
  clicked both counts once in the total.
- **Undo a fix** with the same button. The old address is filled in already.

New emails get the new address too. Vocator publishes the live email again with only that link changed, as a new
[version](#publish-a-version) with the note **Link fixed**. A draft without other changes stays the same as the live email. When
the draft has other changes, Vocator asks whether to change the link there too. The other changes stay unpublished.

[Segments](segments.md) and [campaigns](campaigns.md) that look at this link count clicks on the old and the new address.

A fix counts for this email only, and not for copies of it. In the timeline of a contact, a click shows the address that
it opened: the new one after the fix, and the old one before it. Every fix is in the [activity log](activity.md).

You need the permission **Edit** for emails. You cannot fix:

- links in emails that were sent with **Follow clicks** off, because they go straight to the website. New emails can still
  get the new address
- email addresses and phone numbers
- the links to unsubscribe and to view the email in the browser

#### In a synced pattern

A link in a synced [pattern](patterns.md) changes everywhere that the pattern is. Vocator first shows which other emails and
landing pages change with it. When you agree:

- the pattern gets the new address and is published, with nothing else changed
- all emails and landing pages with the pattern follow, and the emails keep their version number
- the link also works in what was sent of those emails already

When the draft of the pattern has other changes, Vocator asks whether to change the link there too. With **Cancel**, nothing
changes. You also need the permission **Edit** for patterns, and for landing pages when a published one changes.

### Opens

An email has a very small picture in it, and loading it counts as an open. A click also counts as one. To view the email
in the browser does not. See it as an estimate: some inboxes load all pictures by themselves, and others load none.

Under **Advanced**, choose whether opens count per person, only in the totals or not at all. With only totals, Vocator
does not keep who opened the email, also not in the database. An open counts for 90 days.

When your mail service [follows opens too](connect-mail-service.md#who-sees-who-opened), it tells Vocator about them. The first
one counts, whoever saw it, so nobody counts twice. In the timeline, an open that only the service saw says so.

A change counts for emails that go out after you [publish](#publish-a-version) it.

### Devices

With clicks and opens that count per person, the timeline also shows the device under **Show device**: a computer, phone or
tablet, with the browser, the system and the languages of the browser. Administrators also see the
**Anonymized IP address**, which is the address without its last part. Vocator stores [the same details](website-tracking.md#what-vocator-stores) as for a visit to a website, and the
command [`visit:clean-up`](../install/commands.md#clean-up-visits) deletes them after the same number of days.

Some inboxes, such as Gmail, load the pictures themselves. Then nobody knows the device of an open.

## Copy or delete

The menu with the three dots has **Make a copy** and **Delete**. A copy starts with the draft and has no
versions. You choose its [kind](#marketing-or-service) again. A deleted email goes in the [bin](bin.md#emails-in-the-bin), and you can restore it for
30 days with all its versions and results. What contacts already got stays in their timeline, and the links in it keep working.

You cannot delete an email while a [segment](segments.md#emails) has a rule about it, or while a live campaign uses it. Vocator shows
which segments.
