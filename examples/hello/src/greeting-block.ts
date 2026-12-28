import type { EmailBlock, PageBlock } from '@vocator/plugin-kit/server'
import { z } from 'zod'

/**
 * A block for emails and landing pages. What is stored for it is not finished while someone still
 * writes.
 */
const Settings = z.object({
  /** Text with personal fields, as `MergeTextField` of the UI kit gives it. */
  text: z.array(z.looseObject({ type: z.string() })).default([]),
  emoji: z.boolean().default(true),
})

export const greetingBlock: EmailBlock<z.infer<typeof Settings>> = {
  settings: Settings,

  // Nobody can publish the email while there is one of these.
  findProblems: ({ text }) =>
    text.length ? [] : [{ text: 'write the greeting.', texts: { nl: 'schrijf de begroeting.' } }],

  // The email itself. `text` makes what someone wrote safe, and fills in the personal fields.
  draw: ({ text, emoji }, tools) => ({
    tagName: 'mj-text',
    content: `${emoji ? '👋 ' : ''}<strong>${tools.text(text)}</strong>`,
  }),

  // For people who only see text.
  plain: ({ text }, tools) => tools.text(text),
}

/** The same on a landing page, where it is HTML. */
export const greetingOnPage: PageBlock<z.infer<typeof Settings>> = {
  settings: Settings,
  findProblems: greetingBlock.findProblems,
  draw: ({ text, emoji }, tools) => `${emoji ? '👋 ' : ''}<strong>${tools.text(text)}</strong>`,
}
