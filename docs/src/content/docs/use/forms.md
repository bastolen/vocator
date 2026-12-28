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
2. Give it a name. Only people who work in your Vocator see it.
3. Add questions, and choose **Publish** when the form is ready.
4. Choose **Place on a website** and copy the code. See [Place a form](#place-a-form-on-your-website).

A new form starts with a question for the first name and one for the email address. The list of forms has a search and a
filter for the status. They are in the address of the page, so you can share or bookmark what you see.

## Questions

Choose a question at the left to add it after the selected one, or drag it to its place. Then type its title right in
the form.

| Question | What people fill in |
| --- | --- |
| **Short text**, **Long text** | Text, on one line or on several lines |
| **Email**, **Phone**, **URL**, **Number**, **Date** | Something that Vocator checks |
| **Country** | One country from a list |
| **Dropdown**, **Radio buttons** | One of your options |
| **Checkboxes** | One or more of your options |
| **Single checkbox** | Yes or no |
| **Consent** | Whether they agree with your text |
| **Rating** | A number of stars, from 3 up to 10 |
| **Slider** | A number between a minimum and a maximum |
| **Hidden field** | Nothing. Visitors do not see it |

[Plugins](../plugins/form-questions.md) can add more. You cannot ask for a password.

Under **Layout** you find a heading, text, an image, columns, a group and a step break. Drag a question to the side of
another one to put them next to each other.

### Settings of a question

- **Required**: nobody can send the form without an answer.
- **Contact field**: where the answer goes. See [Contact fields](#contact-fields).
- **Help text**: a line below the question.
- **Default value**: what is filled in already.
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
Think twice before you use the contact field **External ID**. A visitor can fill in the ID of someone else, and their
answers then go to that contact.
:::

You cannot delete a contact field while a form uses it.

## Texts of the form

Select the form itself, or choose the tab **Form**, to change the text of the button and the messages. A new form
starts with texts in your own language. A form has no language setting, so make a form for each language.

In some messages, `{least}` and `{most}` become the number that you chose.

## Preview

Open the tab **Preview** to see the form on an example of a landing page. Choose **Computer** or **Phone** for its width,
and **Draft** or **Published** for the version. The gray page around the form is only an example.

You can fill in the form there to try the steps, the conditions and the messages. Nothing is saved, and no contact
changes. Visitors do not see hidden fields, so those are listed above the page.

## After sending

On the tab **Form** you choose what visitors get **After sending**: a message in the place of the form, or another page.
For another page, the whole website goes there.

## Place a form on your website

1. Publish the form.
2. Choose **Place on a website**, and copy the code.
3. Paste it in the HTML of your website, where the form should be.

The code is an `iframe`. It works on every website that accepts HTML, also when visitors have no JavaScript. When you
publish a new version of the form, your website shows it right away. The code stays the same, but a longer form can need
another `height`. For a form with steps, the code has the height of the highest step.

The form cannot know who a visitor is. It never shows what Vocator knows about someone, and never says whether an email
address is known.

### Fill in answers yourself

Your website can fill in answers, with the names of the questions in the address of the `iframe`:

```html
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

| Keys | What they do |
| --- | --- |
| Up or down | Go to another question |
| Enter | Type in the question. Escape goes back |
| Alt with up or down | Move the question |
| Alt with left or right | Move it to another column |
| Alt+F10 | Go to the toolbar of the question |
| Delete | Delete the question |
| Ctrl+Z, or Cmd+Z on a Mac | Undo. With Shift, redo |
| Ctrl+/, or Cmd+/ on a Mac | Search for a question to add |

## Duplicate, rename or delete a form

Open the menu with the three dots. A copy starts as a draft, with everything that is in the draft of the form. When you
delete a form, all its [entries](form-entries.md) go too, and you cannot undo that. The contacts stay.
