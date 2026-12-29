---
title: Blocks for landing pages
description: Show your own blocks on landing pages, with or without JavaScript.
sidebar:
  order: 8
---

A block of your plugin can also be on [landing pages](../use/pages.md). It is the same kind of block as one for
[emails](email-blocks.md), with the same `Look` and `Settings` in `screen.tsx`. Only how it draws itself is different, because
a page is normal HTML. [examples/hello](https://github.com/bastolen/vocator/tree/main/examples/hello) has a greeting for
both, and a countdown that is only for pages.

## Say where the block can be

```json title="package.json"
"blocks": [
  {
    "key": "countdown",
    "title": "Countdown",
    "titles": { "nl": "Aftellen" },
    "on": ["page"],
    "script": true
  }
]
```

| Part       | What it is for                                                                                                                |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `on`       | `"email"`, `"page"` or both. Without it, a block is only for emails. People only see the blocks that fit what they are making |
| `script`   | Whether a page with this block needs your [JavaScript](#javascript)                                                           |
| `websites` | The [other websites](#other-websites) that the block uses                                                                     |

## Draw the block

```ts title="src/server.ts"
const plugin: ServerPlugin = ({ addPageBlock }) => {
  addPageBlock('countdown', {
    settings: z.object({ day: z.string() }),
    findProblems: ({ day }) =>
      day ? [] : [{ text: 'choose a day.', texts: { nl: 'kies een dag.' } }],
    draw: ({ day }, { text }) =>
      `<p class="hello-days"><time datetime="${text(day)}">${text(day)}</time></p>`,
    css: '.hello-days{font-size:2em}',
  });
};
```

| Part                          | What it is for                                                                                              |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `settings` and `findProblems` | The same as for [emails](email-blocks.md#in-the-email)                                                      |
| `draw`                        | The HTML. Put everything that someone wrote in it with `text`, and every address in an `href` with `link`   |
| `css`                         | Styles for your blocks. They are on a page once. Start the names of your classes with the id of your plugin |

Vocator puts the space, the colors and the font that someone chose around it. `look` tells you what those are.

Vocator makes the HTML when someone publishes the page, and keeps it. So a new version of your plugin only changes pages
that someone publishes after that.

## JavaScript

`draw` shows what matters without JavaScript. When something has to move or change, add a `src/page.ts`. `vite build`
turns it into `dist/page/index.js`. Pages load it once, and only when they have a block with `"script": true`.

```ts title="src/page.ts"
for (const time of document.querySelectorAll<HTMLTimeElement>(
  '[data-block="hello/countdown"] time',
)) {
  time.textContent = daysUntil(time.dateTime);
}
```

Vocator puts every block in an element with `data-block`, with the id of your plugin and the key of the block. Give the
script what it needs in the HTML, such as in a `data-` attribute. Everyone can read that, so never put a secret in it.

React and the UI kit are not on a landing page. That keeps pages small.

:::caution
A landing page has the same domain as Vocator itself. Your script can do what the person who looks at the page may do, so
never let it run or show something that comes from a visitor or from another website without checking it.
:::

## Other websites

Browsers only load what is allowed on a landing page. That is the script of your plugin and the pictures of Vocator, and
nothing that is written in the page. A `<script>` or a `style` attribute in the HTML of `draw` does not work.

When your block needs another website, list it:

```json title="package.json"
"websites": {
  "data": ["https://api.example.com"],
  "frames": ["https://player.example.com"]
}
```

`data` is what your script gets with `fetch`, and `frames` is what you show in an `<iframe>`. The page **Plugins** in the
settings shows these websites, so everyone can see what a plugin uses. Scripts, styles and pictures of other websites are
never allowed.

In the preview, a page cannot get to anything of Vocator. A website that only answers to your domain does not work there.

## When something is wrong

- When `draw` fails, the editor says so at the block, and nobody can publish the page.
- Without your plugin, published pages keep the HTML. The script is gone, so visitors see the block as it is without
  JavaScript.
