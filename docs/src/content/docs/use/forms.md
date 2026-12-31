---
title: Forms
description: Make a form, and decide which contact fields the answers go to.
sidebar:
  order: 7
---

You make a form with the same kind of editor as an [email](emails.md): questions at the left, the form in the middle, and
settings at the right. What you can do with forms depends on your [role](roles.md).

## Create a form

1. In the menu under **Content**, choose **Forms** and then **New form**.
2. Give it a name and, if you like, a description. Only people who work in your Vocator see those.
3. Add questions, and choose **Publish** when the form is ready.
4. Choose **Place on a website** and copy the code. See [Place a form](#place-a-form-on-your-website).

A new form starts with a question for the first name and one for the email address. The list of forms has a search, a
filter for the status and one for the [category](categories.md). They are in the address of the page, so you can share or bookmark what you see.

A form has three tabs:

- **Details**: the [results](#results), the description, the [actions](#actions), the [categories](categories.md), and the landing pages that have the form.
- **Editor**: the questions, the texts and what happens after sending.
- **Preview**: what visitors get.

## Questions

Choose a question at the left to add it after the selected one, or drag it to its place. Then type its title right in
the form.

| Question                                            | What people fill in                      |
| --------------------------------------------------- | ---------------------------------------- |
| **Short text**, **Long text**                       | Text, on one line or on several lines    |
| **Email**, **Phone**, **URL**, **Number**, **Date** | Something that Vocator checks            |
| **Country**                                         | One country from a list                  |
| **Dropdown**, **Radio buttons**                     | One of your options                      |
| **Checkboxes**                                      | One or more of your options              |
| **Single checkbox**                                 | Yes or no                                |
| **Consent**                                         | Whether they agree with your text        |
| **Rating**                                          | A number of stars, from 3 up to 10       |
| **Slider**                                          | A number between a minimum and a maximum |
| **Hidden field**                                    | Nothing. Visitors do not see it          |

[Plugins](../plugins/form-questions.md) can add more. You cannot ask for a password.

Under **Layout** you find a heading, text, an image, columns, a group and a step break. Drag a question to the side of
another one to put them next to each other.

### Settings of a question

- **Required**: nobody can send the form without an answer.
- **Contact field**: where the answer goes. See [Contact fields](#contact-fields).
- **Help text**: a line below the question.
- **Default value**: what is filled in already.

**More settings** opens a window with what you hardly ever need:

- **Limits**: the longest answer, or the lowest and highest number.
- **Error message**: what visitors read when their answer is not right. Without one, they get the message of the form.
- **Name**: what emails and other systems call the answer.

The name follows the title until you choose one yourself. Once you publish the form, the names of its questions are
fixed. You can still change the titles.

### Options

Type the options of radio buttons, checkboxes and a dropdown right on the form. A dropdown shows its options while it is
selected.

- <kbd>Enter</kbd> adds an option below, and <kbd>Backspace</kbd> deletes an empty one.
- Up and down go to another option. With <kbd>Alt</kbd>, they move the option.
- Paste a list with an option on each line, and you get them all at once.

A question with more than 12 options shows the first 10 in the editor. **All options** opens the rest. Visitors always
get every option.

**Edit options** at the right opens a window with more room. There you can drag options to another place, paste a list,
and see the values. People read the label, and the value is stored. The value follows the label until you change it, or
until the form or the contact field uses that value already.

### Consent

Use **Consent** when someone has to agree with something, such as receiving emails. You can add a link after the text, for
example to your privacy policy.

**Ticked in advance** is off. In many countries, consent only counts when people tick the box themselves.

Is the question about receiving marketing emails? Choose **Consent for marketing emails** under **Contact field**. When
someone who [unsubscribed](contacts.md#unsubscribed) then ticks the box, they get marketing emails again. That does not
count for a box that was ticked in advance. Other consent questions never subscribe anyone again.

## Steps

A long form is easier in steps. Add a **Step break** where the next step starts. Visitors then get the buttons **Next**
and **Back**, and see how far they are. Vocator checks a step before the next one opens, and what people filled in stays
there when they go back. An entry is only saved when someone sends the whole form.

You change the texts of the buttons and of the progress on the tab **Form**. In the progress, `{step}` and `{steps}`
become numbers.

## Conditions

With a condition, a question only shows when earlier answers fit. For example, **Which clay do you use?** only shows when
**Course** is **Ceramics**.

1. Select the question, and choose **Add a condition** at the right.
2. Choose an earlier question and what its answer has to be.
3. Add more rules when you need them. Choose **and** or **or** between them, or make a group of rules, as in
   [segments](segments.md).

Every block can have a condition, except a hidden field. In the editor, a line above the block says when it shows.

- **More questions with one condition**: put them in a **Group**, and give the group the condition. Drag a question into
  it, or use **Move** in the toolbar when the question is next to the group. Visitors do not see the group itself.
- **A whole step**: give the step break a condition. It is for the step that starts there. Without it, visitors go on
  to the next one.

Vocator does not save answers to questions that do not show, and does not ask for them, also when they are required. A
hidden field in a group or a step that does not show is not saved either.

A condition can only use questions that come before it. When you move or delete such a question, Vocator says so before
you publish.

### Without JavaScript

The form still works for visitors without JavaScript. They see all steps below each other, with every question. Nobody
has to answer a question with a condition then, and Vocator still only saves the answers that fit the conditions.

## Contact fields

Choose in the settings of a question which contact field gets the answer. You only see fields that can hold that kind of
answer. Without a contact field, the answer only stays with the entry.

A dropdown, radio buttons and checkboxes keep their own options, also when they go to a contact field with options. Next
to each option you see whether the contact field has it. An answer that the field does not have only stays with the
entry. With **Use the options of the contact field** you take over all of them.

:::caution
Think twice before you use the contact field **External ID** or **Vocator ID**. Whoever has the ID of someone else can
change that contact with the form.
:::

### Send the Vocator ID along

Every contact has a Vocator ID, also an [anonymous one](contacts.md#anonymous-contacts). With it, a form knows for certain
which contact it is about:

1. Add a **Hidden field**, and choose the contact field **Vocator ID**.
2. Fill it in from outside the form. Your own website can do that, an app [through the API](../api/forms.md#keep-the-same-contact),
   or a link in an email with the [merge tag](emails.md#the-vocator-id) for it.

Visitors never see whether an ID exists. See also [which contact gets the answers](form-entries.md#which-contact-gets-the-answers).

You cannot delete a contact field while a form uses it.

## Texts of the form

Select the form itself, or choose the tab **Form**, to change the text of the button. **Edit messages** opens a window
with what visitors read while they fill in the form. A new form starts with texts in your own language. A form has no language setting, so make a form for each language.

In some messages, `{least}` and `{most}` become the number that you chose.

## Preview

Open the tab **Preview** to see the form on an example of a landing page. Choose **Computer** or **Phone** for its width,
and **Draft** or **Published** for the version. The gray page around the form is only an example.

With the look of the website, the preview is plain, because Vocator does not know that website.

You can fill in the form there to try the steps, the conditions and the messages. Nothing is saved, and no contact
changes. Visitors do not see hidden fields, so those are listed above the page.

## While sending

While a form is being sent, the button shows that it is busy and the form gets a bit darker. Nobody can click in it until
it is done. Sending the same form more than once gives one entry.

Under **While sending**, on the tab **Form**, you can add a text such as "Please wait", and an image above it. Both are
optional. The preview shows them for a moment when you send the form there.

What someone types while the form is being sent does not go along. It stays in the form when sending did not work.

## After sending

On the tab **Form** you choose what visitors get **After sending**: a message in the place of the form, or another page.
For another page, the whole website goes there.

## Actions

Under **When someone sends it**, on the tab **Form**, you choose what else happens. Choose **Add an action**:

| Action                              | What it does                                                                                                                                        |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Add or remove tags**              | Changes the tags of the contact                                                                                                                     |
| **Add to or remove from a segment** | Does the same as adding or removing someone by hand in a [segment](segments.md). What a colleague chose for that contact stays                      |
| **Change score**                    | Adds points to one or more [scores](scores.md#points-from-one-form), or takes them away. When a rule gives points for every form, these come on top |
| **Email a colleague**               | Sends an email with a link to the entry. **Put the answers in the email** also adds the answers, except those for sensitive contact fields          |
| **Email the person who sent it**    | Sends an [email](emails.md) that you made to the address that someone filled in                                                                     |

[Plugins](../plugins/form-actions.md) can add more. A form can have several actions, and they run from top to bottom.
You can change them on the tab **Details**, and in the editor with **Edit actions**. They belong to the draft, so they start to work after you publish. An entry keeps the actions that the form had when
someone sent it.

The entry is always saved first, and visitors never wait for an email. When an action fails, nothing is lost: see
[What happened with an entry](form-entries.md#what-happened-with-an-entry).

An [anonymous contact](contacts.md#anonymous-contacts) gets the tags, and a colleague gets the email. Vocator skips the
actions for a segment, for a score and for an email to the person, because that contact is never in a segment, has no scores and
gets no emails.

You can only choose a segment that you may change yourself, and a colleague who may see entries. To email the person, you
need the permission **Send to one person** for emails.

### Email the person

Use this for a reply, such as a thank you or a link to a brochure. The email can have the
[answers of the form](emails.md#answers-of-a-form) and details of the contact. It is always the newest published version, and
the [timeline](contacts.md#timeline-and-notes) of the contact shows it, with the entry it is about.

The form needs an email question that goes to the contact field **Email address**. Without an answer there, nothing is sent.

For a confirmation, choose a [service email](emails.md#marketing-or-service). A marketing email does not go to someone who
unsubscribed.

Anyone can fill in the address of someone else, so Vocator is careful:

- One address gets at most 5 of these emails a day, from all forms together.
- An entry that looks like spam sends nothing, until you choose **Not spam**.
- When a form changed the email address of a contact, such as through an external ID, the email has no details of
  that contact. The merge tags then have the words for when they are empty.

:::tip
Whoever fills in the form decides what is in the answers. Leave out questions with a long answer, so nobody can use your form to
send their own message to someone else.
:::

## Results

On the tab **Details** you see how often people saw the form, started filling it in and sent it, and how much spam Vocator
stopped. Choose the last 7, 30 or 90 days. A graph shows how often people sent it each day. The numbers of the last 30
days are also next to the form in the editor.

These are views and not people. Vocator uses no cookies for this and keeps nothing about who it was, so someone who comes
back counts again. Search engines and other programs that say what they are do not count, and neither does a preview. For
[your own HTML](#own-html), Vocator only knows how often people sent it.

## Place a form on your website

For a landing page that you make in Vocator, you do not need any code. Add the block [Form](pages.md#add-a-form) there.
On any other website:

1. Publish the form.
2. Choose **Place on a website**, and then the way that fits your website.
3. Copy the code, and paste it in the HTML of your website, where the form should be.

| Way          | When                                     | Good to know                                                      |
| ------------ | ---------------------------------------- | ----------------------------------------------------------------- |
| **Script**   | Most websites                            | Always has the right height, and can have the look of the website |
| **Iframe**   | Websites that do not allow scripts       | Also works for visitors without JavaScript. Always has the theme  |
| **Own HTML** | Developers who write the form themselves | Change it yourself when the form changes                          |

Developers can also build the whole form themselves [with the API](../api/forms.md), for example in an app.

With the script and the iframe, visitors get a new version as soon as you publish it. The code stays the same, but a
longer form in an iframe can need another `height`. For a form with steps, the code has the height of the highest step.

[Plugins](../plugins/form-questions.md#a-way-to-place-a-form) can add other ways.

The form cannot know who a visitor is. It never shows what Vocator knows about someone, and never says whether an email
address is known.

### The look

Select the form itself, and choose the **Look on a website**:

- **Vocator theme**: the form looks the same on every website, whatever styles that has. Choose which
  [theme](themes.md) under **Theme**.
- **Look of the website**: the form takes over its fonts and colors, and Vocator only decides where everything is. This
  works with the script. An iframe cannot take over anything, so it keeps the theme.

The look belongs to the draft, so visitors see it after you publish.

With the look of the website, a developer can change everything with CSS. The form is in `.vocator-form`, and its
classes start with `vf-`, such as `.vf-title`, `.vf-field`, `.vf-error`, `.vf-send` and `.vf-sending`.

The text in a field is 16 pixels, unless the theme or the CSS of the website says something else. An iPhone zooms in when
someone taps a field with smaller text.

### Allowed websites

Without a list, every website can show your forms. To stop others from copying them to theirs, choose **Edit** at **Websites that
may show forms** under **Settings**, **Websites**, on the tab **Forms**. Then use **Add a website**. `example.com` also allows `www.example.com` and
`shop.example.com`. The list is for all forms, and works right away, without publishing. It can also be in
[`.env`](../install/settings.md), as `FORM_WEBSITES`.

This keeps your forms off other websites. It does not stop someone who really wants to send you something with a program of
their own.

### Own HTML

Turn on **Accept entries from own HTML**, and start with the example that you get. The `name` of a field is the name of
the question. Vocator checks every answer in the same way. When something is not right, visitors go on with the form in
Vocator, with their answers in it. Afterwards they get the message there, or the page that you chose.

Vocator cannot see how fast someone filled in your HTML, so more [spam](form-entries.md#spam) can come through. Keep the
field `contact-url` in it: people do not see it, and many spammers fill it in.

### A website with a Content Security Policy

A website can have a list of what it may load. Add the address of your Vocator to `script-src`, `connect-src` and
`img-src` for the script, to `frame-src` for the iframe, and to `form-action` for your own HTML.

### Fill in answers yourself

Your website can fill in answers, with the names of the questions. For the script, put them in `data-answers`. For the
iframe, put them in the address:

```html
<script
  src="https://vocator.example.com/e/form.js"
  data-vocator-form="…"
  data-answers="course=pottery&campaign=spring"
  async
></script>
<iframe src="https://vocator.example.com/e/forms/…?course=pottery&campaign=spring"></iframe>
```

This also works for a hidden field. It does not work for a single checkbox or consent, because visitors have to tick
those themselves. Someone can change an address, so do not trust a hidden field for something important.

## What happens with the answers

Every time someone sends the form, that is an [entry](form-entries.md). Vocator then looks for the contact.

## Draft and publish

Everything you change is saved in the draft. Visitors get the published version, so nothing changes for them until you
choose **Publish**. When something is not finished, Vocator says what it is and brings you there.

With **Discard changes**, the draft is the same as the published version again.

Vocator keeps the draft and the published version, and no older ones.

## Keyboard

| Keys                      | What they do                           |
| ------------------------- | -------------------------------------- |
| Up or down                | Go to another question                 |
| Enter                     | Type in the question. Escape goes back |
| Alt with up or down       | Move the question                      |
| Alt with left or right    | Move it to another column              |
| Alt+F10                   | Go to the toolbar of the question      |
| Delete                    | Delete the question                    |
| Ctrl+Z, or Cmd+Z on a Mac | Undo. With Shift, redo                 |
| Ctrl+/, or Cmd+/ on a Mac | Search for a question to add           |

## Duplicate, rename or delete a form

Open the menu with the three dots. A copy starts as a draft, with everything that is in the draft of the form. A deleted
form goes in the [bin](bin.md#forms) with all its [entries](form-entries.md), and you can restore it for 30 days. The contacts stay. Vocator shows which
landing pages and patterns have the form, because visitors do not see it there any more.
